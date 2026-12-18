"""Stage 4: Symbolic Risk & Contradiction Engine + Readiness Scoring."""

from __future__ import annotations

from dataclasses import dataclass
import re

from .grounder import GroundingResult
from .schemas import (
    DIMENSION_WEIGHTS,
    DIMENSIONS,
    UNRESOLVED_SENTINEL,
    BriefField,
    ChecklistItem,
    ClarifyingQuestion,
    ContradictionItem,
    DimensionCategory,
)


@dataclass(frozen=True)
class CueMatch:
    """Exact character match for a symbolic risk cue in raw_text."""

    quote: str
    start_idx: int
    end_idx: int
    group: str


_SIMPLICITY_PATTERNS = [
    r"\b(?:1[\s-]?page|one[\s-]?page|single[\s-]?page)\b",
    r"\bsimple\b",
    r"\bbasic\b",
    r"\bminimal(?:ist)?\b",
    r"\blightweight\b",
    r"\bstatic\s+(?:site|website|page)\b",
    r"\blanding\s+page\b",
    r"\bbrochure\s+(?:site|website)\b",
    r"\bmvp\b",
]

_URGENCY_PATTERNS = [
    r"\bquickly\b",
    r"\bquick\b",
    r"\basap\b",
    r"\burgent(?:ly)?\b",
    r"\bimmediately\b",
    r"\btomorrow\b",
    r"\bthis\s+week\b",
    r"\b(?:2|two)\s+days\b",
    r"\b48\s*hours\b",
    r"\bthis\s+weekend\b",
    r"\bright\s+away\b",
    r"\brush\b",
]

_BUDGET_PATTERNS = [
    r"\blow[\s-]?budget\b",
    r"\btight\s+budget\b",
    r"\bsmall\s+budget\b",
    r"\bcheap(?:ly)?\b",
    r"\bshoestring\b",
    r"\bminimal\s+(?:cost|budget)\b",
    r"\bunder\s+\$[1-5]00\b",
]

_COMPLEXITY_PATTERNS = [
    r"\buser\s+login\b",
    r"\badmin\s+dashboard\b",
    r"\badmin\s+panel\b",
    r"\bstripe(?:\s+checkout)?\b",
    r"\bcheckout\b",
    r"\bmulti[\s-]?vendor\b",
    r"\bmarketplace\b",
    r"\be[\s-]?commerce\b",
    r"\bshopping\s+cart\b",
    r"\bpayments?(?:\s+gateway)?\b",
    r"\bauthentication\b",
    r"\buser\s+accounts?\b",
    r"\breal[\s-]?time\s+chat\b",
    r"\bai\s+chatbot\b",
    r"\bchatbot\b",
    r"\bdashboard\b",
    r"\blogin\b",
    r"\brole[\s-]?based\b",
    r"\brbac\b",
    r"\breal[\s-]?time\b",
    r"\bsubscriptions?\b",
    r"\bmobile\s+app\b",
    r"\bios\s+and\s+android\b",
]


_NEGATION_WINDOW_RE = re.compile(
    r"(?:\b(?:no|not|without|skip|exclude|excluding|never)\b|don['’]?t\s+(?:need|want)|do\s+not\s+(?:need|want))[^.!?\n]{0,45}$",
    flags=re.IGNORECASE,
)


def is_negated_match(raw_text: str, start_idx: int) -> bool:
    """Return True when a match is preceded by a negation cue in the same clause."""
    clause_start = max(0, start_idx - 55)
    prefix = raw_text[clause_start:start_idx]
    # Stop at the nearest sentence/clause break
    for sep in (".", "!", "?", "\n", ";"):
        pos = prefix.rfind(sep)
        if pos != -1:
            prefix = prefix[pos + 1 :]
    return bool(_NEGATION_WINDOW_RE.search(prefix))


def _find_cues(raw_text: str, patterns: list[str], group: str) -> list[CueMatch]:
    """Find non-overlapping symbolic cue matches in raw_text, sorted by position."""
    matches: list[CueMatch] = []
    occupied: list[tuple[int, int]] = []

    for pat in patterns:
        for m in re.finditer(pat, raw_text, flags=re.IGNORECASE):
            start, end = m.span()
            if group == "complexity" and is_negated_match(raw_text, start):
                continue
            overlaps = any(
                not (end <= o_start or start >= o_end) for o_start, o_end in occupied
            )
            if not overlaps:
                occupied.append((start, end))
                matches.append(
                    CueMatch(
                        quote=raw_text[start:end],
                        start_idx=start,
                        end_idx=end,
                        group=group,
                    )
                )

    matches.sort(key=lambda c: c.start_idx)
    return matches


def detect_contradictions(
    raw_text: str, existing_questions: list[ClarifyingQuestion]
) -> tuple[list[ContradictionItem], list[ClarifyingQuestion]]:
    """
    Detect incompatible scope, timeline, and budget cues in raw_text.

    Returns (contradictions, updated_questions) with High-priority questions
    auto-injected for each conflict.
    """
    if not raw_text.strip():
        return [], list(existing_questions)

    simplicity_cues = _find_cues(raw_text, _SIMPLICITY_PATTERNS, "simplicity")
    urgency_cues = _find_cues(raw_text, _URGENCY_PATTERNS, "urgency")
    budget_cues = _find_cues(raw_text, _BUDGET_PATTERNS, "budget")
    complexity_cues = _find_cues(raw_text, _COMPLEXITY_PATTERNS, "complexity")

    contradictions: list[ContradictionItem] = []
    questions = list(existing_questions)

    if not complexity_cues:
        return contradictions, questions

    # Pair the primary complex cue(s) cleanly with conflicting constraints
    complex_summary = ", ".join(f'"{c.quote}"' for c in complexity_cues[:3])
    primary_complex = complexity_cues[0]

    if simplicity_cues:
        cue_a = simplicity_cues[0]
        # Prefer the complex cue furthest from cue_a or most representative
        cue_b = primary_complex
        conflict_id = "conflict-scope-simplicity"
        q_id = "q-conflict-scope-simplicity"
        contradictions.append(
            ContradictionItem(
                id=conflict_id,
                title="Scope vs. Simplicity Contradiction",
                severity="High",
                reason=(
                    f'Client requests a "{cue_a.quote}" build alongside complex '
                    f"architecture cues ({complex_summary}) requiring auth, state, or integrations."
                ),
                quote_a=cue_a.quote,
                start_idx_a=cue_a.start_idx,
                end_idx_a=cue_a.end_idx,
                quote_b=cue_b.quote,
                start_idx_b=cue_b.start_idx,
                end_idx_b=cue_b.end_idx,
                question_id=q_id,
            )
        )
        questions.insert(
            0,
            ClarifyingQuestion(
                id=q_id,
                priority="High",
                question=(
                    f'You mentioned "{cue_a.quote}" as well as {complex_summary}. '
                    f"Should we scope an initial single-page MVP first, or plan a full multi-view application?"
                ),
                linked_item_id=conflict_id,
            ),
        )

    if budget_cues:
        cue_a = budget_cues[0]
        cue_b = primary_complex
        conflict_id = "conflict-budget-complexity"
        q_id = "q-conflict-budget-complexity"
        contradictions.append(
            ContradictionItem(
                id=conflict_id,
                title="Budget vs. Feature Complexity Contradiction",
                severity="High",
                reason=(
                    f'A "{cue_a.quote}" constraint conflicts with custom backend/payment '
                    f"requirements ({complex_summary})."
                ),
                quote_a=cue_a.quote,
                start_idx_a=cue_a.start_idx,
                end_idx_a=cue_a.end_idx,
                quote_b=cue_b.quote,
                start_idx_b=cue_b.start_idx,
                end_idx_b=cue_b.end_idx,
                question_id=q_id,
            )
        )
        questions.insert(
            0,
            ClarifyingQuestion(
                id=q_id,
                priority="High",
                question=(
                    f'Given the "{cue_a.quote}" constraint, which features among {complex_summary} '
                    f"are mandatory for v1 versus deferred to phase 2?"
                ),
                linked_item_id=conflict_id,
            ),
        )

    if urgency_cues:
        cue_a = urgency_cues[0]
        cue_b = complexity_cues[-1] if len(complexity_cues) > 1 else primary_complex
        conflict_id = "conflict-timeline-complexity"
        q_id = "q-conflict-timeline-complexity"
        contradictions.append(
            ContradictionItem(
                id=conflict_id,
                title="Timeline vs. Engineering Scope Risk",
                severity="High",
                reason=(
                    f'Urgent delivery cue "{cue_a.quote}" may be incompatible with '
                    f"building and testing {complex_summary}."
                ),
                quote_a=cue_a.quote,
                start_idx_a=cue_a.start_idx,
                end_idx_a=cue_a.end_idx,
                quote_b=cue_b.quote,
                start_idx_b=cue_b.start_idx,
                end_idx_b=cue_b.end_idx,
                question_id=q_id,
            )
        )
        questions.insert(
            0,
            ClarifyingQuestion(
                id=q_id,
                priority="High",
                question=(
                    f'To meet the "{cue_a.quote}" timeline, what is the hard target launch date, '
                    f"and can complex modules ({complex_summary}) be phased?"
                ),
                linked_item_id=conflict_id,
            ),
        )

    return contradictions, questions


def build_brief_fields(grounding: GroundingResult) -> dict[DimensionCategory, BriefField]:
    """
    Build the editable brief strictly from grounded confirmed items.

    Any dimension without at least one verified confirmed item is forced to
    'To be confirmed'.
    """
    fields: dict[DimensionCategory, BriefField] = {}
    for category in DIMENSIONS:
        items = [c for c in grounding.confirmed if c.category == category]
        if items:
            summary = "; ".join(f"{item.label}: {item.value}" for item in items)
            fields[category] = BriefField(
                category=category,
                status="Confirmed",
                value=summary,
                confirmed_item_ids=[item.id for item in items],
            )
        else:
            fields[category] = BriefField(
                category=category,
                status="To be confirmed",
                value=UNRESOLVED_SENTINEL,
                confirmed_item_ids=[],
            )
    return fields


def build_deliverables_checklist(grounding: GroundingResult) -> list[ChecklistItem]:
    """Build deliverables checklist strictly from confirmed Deliverables items."""
    deliv_items = [c for c in grounding.confirmed if c.category == "Deliverables"]
    if not deliv_items:
        return [
            ChecklistItem(
                id="deliv-tbc",
                label="Deliverables",
                value=UNRESOLVED_SENTINEL,
                confirmed=False,
                source_quote=None,
                linked_item_id=None,
            )
        ]

    return [
        ChecklistItem(
            id=f"chk-{item.id}",
            label=item.label,
            value=item.value,
            confirmed=True,
            source_quote=item.source_quote,
            linked_item_id=item.id,
        )
        for item in deliv_items
    ]


def compute_readiness_index(grounding: GroundingResult) -> int:
    """
    Compute weighted Brief Readiness Index (0-100%) across the 6 dimensions.

    Weighting: Deliverables 25, Features 20, Timeline 15, Constraints 15,
    Content Ownership 15, Definition of Done 10.
    """
    total = 0.0
    for category in DIMENSIONS:
        weight = DIMENSION_WEIGHTS[category]
        has_confirmed = any(c.category == category for c in grounding.confirmed)
        has_unclear = any(u.category == category for u in grounding.unclear)

        if has_confirmed and not has_unclear:
            total += weight * 1.0
        elif has_confirmed and has_unclear:
            total += weight * 0.65
        elif has_unclear:
            total += weight * 0.25
        else:
            total += 0.0

    return max(0, min(100, round(total)))
