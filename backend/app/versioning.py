"""Phase 1: Multi-turn client reply merger and deterministic brief version diffing."""

from __future__ import annotations

from typing import Callable, Literal
from pydantic import BaseModel, Field

from .domain_profiles import (
    DomainProfile,
    evaluate_readiness_with_profile,
    resolve_domain_profile,
)
from .grounder import ground_extraction
from .risk_engine import detect_contradictions
from .schemas import (
    DIMENSIONS,
    UNRESOLVED_SENTINEL,
    AnalyzeResponse,
    AuditTelemetry,
    BriefField,
    ChecklistItem,
    ClarifyingQuestion,
    DimensionCategory,
    GeminiExtractionOutput,
    GroundedConfirmedItem,
    GroundedUnclearItem,
    MissingItem,
)

RetentionMode = Literal["ephemeral", "persisted_workspace"]
BriefLifecycleStatus = Literal[
    "Draft", "In Clarification", "Ready for Estimate", "Approved"
]
ChangeType = Literal["resolved", "amended", "unchanged", "reverted_to_tbc"]

ExtractorCallable = Callable[
    [str],
    tuple[
        GeminiExtractionOutput,
        Literal["gemini", "offline_fallback", "empty_input"],
    ],
]


class FieldChange(BaseModel):
    """Auditable field-level transition between two brief versions."""

    category: DimensionCategory
    change_type: ChangeType
    previous_value: str
    new_value: str
    trigger_quote: str | None = None
    reason: str


class VersionDiff(BaseModel):
    """Structured diff produced when merging a client clarification reply."""

    from_version: int = Field(..., ge=1)
    to_version: int = Field(..., ge=2)
    resolved_count: int = Field(..., ge=0)
    amended_count: int = Field(..., ge=0)
    remaining_tbc_count: int = Field(..., ge=0)
    readiness_delta: int
    field_changes: list[FieldChange]


class MergeReplyRequest(BaseModel):
    """Stateless or workspace-scoped multi-turn reply merge payload."""

    previous_brief: AnalyzeResponse
    previous_version: int = Field(default=1, ge=1)
    client_reply: str
    domain_profile_id: str = Field(default="web_app")
    custom_profile: DomainProfile | None = None
    retention_mode: RetentionMode = "ephemeral"
    source_label: str = Field(default="Client Reply", min_length=1, max_length=120)


class MergeReplyResponse(BaseModel):
    """Versioned brief output after grounded multi-turn reply merge."""

    version: int = Field(..., ge=2)
    status: BriefLifecycleStatus
    retention_mode: RetentionMode
    domain_profile_id: str
    ready_for_estimate: bool
    blocking_dimensions: list[DimensionCategory]
    merged_brief: AnalyzeResponse
    diff: VersionDiff


def compute_version_diff(
    previous_fields: dict[DimensionCategory, BriefField],
    next_fields: dict[DimensionCategory, BriefField],
    from_version: int,
    to_version: int,
    previous_readiness: int,
    next_readiness: int,
    reply_confirmed: list[GroundedConfirmedItem],
) -> VersionDiff:
    """Compute an auditable dimension-by-dimension diff across brief versions."""
    changes: list[FieldChange] = []
    resolved_count = 0
    amended_count = 0
    remaining_tbc = 0

    for category in DIMENSIONS:
        prev = previous_fields[category]
        curr = next_fields[category]
        cat_quotes = [c.source_quote for c in reply_confirmed if c.category == category]
        trigger_quote = cat_quotes[0] if cat_quotes else None

        was_tbc = prev.status == "To be confirmed" or prev.value == UNRESOLVED_SENTINEL
        is_tbc = curr.status == "To be confirmed" or curr.value == UNRESOLVED_SENTINEL

        if is_tbc:
            remaining_tbc += 1

        if was_tbc and not is_tbc:
            resolved_count += 1
            change_type: ChangeType = "resolved"
            reason = "Resolved from 'To be confirmed' using grounded client reply."
        elif not was_tbc and is_tbc:
            change_type = "reverted_to_tbc"
            reason = "Reverted to 'To be confirmed' due to missing verified confirmation."
        elif prev.value != curr.value:
            amended_count += 1
            change_type = "amended"
            reason = "Appended newly grounded details from client reply."
        else:
            change_type = "unchanged"
            reason = "No verified updates for this dimension in the client reply."

        changes.append(
            FieldChange(
                category=category,
                change_type=change_type,
                previous_value=prev.value,
                new_value=curr.value,
                trigger_quote=trigger_quote,
                reason=reason,
            )
        )

    return VersionDiff(
        from_version=from_version,
        to_version=to_version,
        resolved_count=resolved_count,
        amended_count=amended_count,
        remaining_tbc_count=remaining_tbc,
        readiness_delta=next_readiness - previous_readiness,
        field_changes=changes,
    )


def merge_client_reply(
    request: MergeReplyRequest,
    extractor_fn: ExtractorCallable,
    latency_ms: float = 0.0,
) -> MergeReplyResponse:
    """
    Merge a client's clarification reply into an existing brief strictly
    preserving zero-hallucination verification invariants.
    """
    profile = resolve_domain_profile(
        profile_id=request.domain_profile_id,
        custom_profile=request.custom_profile,
    )
    prev = request.previous_brief
    reply_text = request.client_reply

    # Run Stage 2 & Stage 3 strictly against the new client reply
    extraction, mode = extractor_fn(reply_text)
    reply_grounding = ground_extraction(reply_text, extraction)

    # Namespace newly grounded IDs by version so citations never collide
    next_version = request.previous_version + 1
    prefix = f"v{next_version}"
    offset_base = len(prev.raw_text) + (2 if prev.raw_text else 0)
    combined_raw = (
        f"{prev.raw_text}\n\n{reply_text}" if prev.raw_text else reply_text
    )

    new_confirmed: list[GroundedConfirmedItem] = [
        GroundedConfirmedItem(
            id=f"{prefix}-{c.id}",
            category=c.category,
            label=c.label,
            value=c.value,
            source_quote=c.source_quote,
            start_idx=offset_base + c.start_idx,
            end_idx=offset_base + c.end_idx,
            verified=True,
        )
        for c in reply_grounding.confirmed
    ]

    new_unclear: list[GroundedUnclearItem] = [
        GroundedUnclearItem(
            id=f"{prefix}-{u.id}",
            category=u.category,
            term=u.term,
            reason=u.reason,
            source_quote=u.source_quote,
            start_idx=offset_base + u.start_idx,
            end_idx=offset_base + u.end_idx,
            verified=True,
        )
        for u in reply_grounding.unclear
    ]

    merged_confirmed = list(prev.confirmed) + new_confirmed
    resolved_categories_in_reply = {c.category for c in new_confirmed}

    # Retain unclear items for dimensions not newly resolved by concrete answers
    merged_unclear = [
        u for u in prev.unclear if u.category not in resolved_categories_in_reply
    ] + new_unclear

    merged_confirmed_cats = {c.category for c in merged_confirmed}
    merged_missing: list[MissingItem] = [
        m for m in prev.missing if m.category not in merged_confirmed_cats
    ]

    # Rebuild brief fields strictly from merged verified items
    merged_fields: dict[DimensionCategory, BriefField] = {}
    for category in DIMENSIONS:
        cat_items = [c for c in merged_confirmed if c.category == category]
        if cat_items:
            merged_fields[category] = BriefField(
                category=category,
                status="Confirmed",
                value="; ".join(f"{item.label}: {item.value}" for item in cat_items),
                confirmed_item_ids=[item.id for item in cat_items],
            )
        else:
            merged_fields[category] = BriefField(
                category=category,
                status="To be confirmed",
                value=UNRESOLVED_SENTINEL,
                confirmed_item_ids=[],
            )

    deliv_items = [c for c in merged_confirmed if c.category == "Deliverables"]
    merged_checklist = (
        [
            ChecklistItem(
                id=f"chk-{d.id}",
                label=d.label,
                value=d.value,
                confirmed=True,
                source_quote=d.source_quote,
                linked_item_id=d.id,
            )
            for d in deliv_items
        ]
        if deliv_items
        else [
            ChecklistItem(
                id="deliv-tbc",
                label="Deliverables",
                value=UNRESOLVED_SENTINEL,
                confirmed=False,
                source_quote=None,
                linked_item_id=None,
            )
        ]
    )

    # Re-run Stage 4 contradiction check across the combined conversation thread
    surviving_question_links = (
        {c.id for c in merged_confirmed}
        | {u.id for u in merged_unclear}
        | {m.id for m in merged_missing}
    )
    carried_questions: list[ClarifyingQuestion] = [
        q
        for q in prev.questions
        if q.linked_item_id in surviving_question_links
    ]

    # Exclude missing-dimension questions for dimensions already confirmed in merged_confirmed_cats
    stale_missing_ids = {
        m.id for m in reply_grounding.missing if m.category in merged_confirmed_cats
    }
    new_questions = [
        ClarifyingQuestion(
            id=f"{prefix}-{q.id}",
            priority=q.priority,
            question=q.question,
            linked_item_id=(
                f"{prefix}-{q.linked_item_id}"
                if any(c.id == q.linked_item_id for c in reply_grounding.confirmed)
                or any(u.id == q.linked_item_id for u in reply_grounding.unclear)
                else q.linked_item_id
            ),
        )
        for q in reply_grounding.questions
        if q.linked_item_id not in stale_missing_ids
    ]

    contradictions, updated_questions = detect_contradictions(
        combined_raw, carried_questions + new_questions
    )

    # If the client reply explicitly resolved Timeline or numeric Budget without
    # adding new unclear cues for that dimension, clear the resolved contradiction.
    resolved_conflict_ids: set[str] = set()
    if "Timeline" in resolved_categories_in_reply and not any(
        u.category == "Timeline" for u in new_unclear
    ):
        resolved_conflict_ids.add("conflict-timeline-complexity")
    if any(
        c.category == "Constraints" and "budget" in c.label.lower()
        for c in new_confirmed
    ) and not any(u.category == "Constraints" for u in new_unclear):
        resolved_conflict_ids.add("conflict-budget-complexity")

    if resolved_conflict_ids:
        contradictions = [
            c for c in contradictions if c.id not in resolved_conflict_ids
        ]
        updated_questions = [
            q
            for q in updated_questions
            if q.linked_item_id not in resolved_conflict_ids
        ]

    eval_result = evaluate_readiness_with_profile(
        confirmed_categories=(c.category for c in merged_confirmed),
        unclear_categories=(u.category for u in merged_unclear),
        profile=profile,
        has_high_contradictions=any(c.severity == "High" for c in contradictions),
    )

    diff = compute_version_diff(
        previous_fields=prev.brief_fields,
        next_fields=merged_fields,
        from_version=request.previous_version,
        to_version=next_version,
        previous_readiness=prev.readiness_index,
        next_readiness=eval_result.readiness_index,
        reply_confirmed=new_confirmed,
    )

    status: BriefLifecycleStatus = (
        "Ready for Estimate"
        if eval_result.ready_for_estimate
        else ("In Clarification" if merged_confirmed else "Draft")
    )

    telemetry = AuditTelemetry(
        quotes_verified=len(merged_confirmed) + len(merged_unclear),
        hallucinations_blocked=(
            prev.telemetry.hallucinations_blocked + reply_grounding.hallucinations_blocked
        ),
        grounding_rate=100.0,
        latency_ms=latency_ms,
    )

    merged_brief = AnalyzeResponse(
        raw_text=combined_raw,
        confirmed=merged_confirmed,
        unclear=merged_unclear,
        missing=merged_missing,
        questions=updated_questions,
        contradictions=contradictions,
        brief_fields=merged_fields,
        deliverables_checklist=merged_checklist,
        readiness_index=eval_result.readiness_index,
        telemetry=telemetry,
        mode=mode,
    )

    return MergeReplyResponse(
        version=next_version,
        status=status,
        retention_mode=request.retention_mode,
        domain_profile_id=profile.id,
        ready_for_estimate=eval_result.ready_for_estimate,
        blocking_dimensions=eval_result.blocking_dimensions,
        merged_brief=merged_brief,
        diff=diff,
    )
