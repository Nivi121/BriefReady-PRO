"""Stage 3: Deterministic Quote Grounder (Hand-Written Anti-Hallucination Guardrail)."""

from __future__ import annotations

from dataclasses import dataclass
import re
from typing import Iterable

from .schemas import (
    DIMENSIONS,
    ClarifyingQuestion,
    DimensionCategory,
    GeminiExtractionOutput,
    GroundedConfirmedItem,
    GroundedUnclearItem,
    MissingItem,
)

_SMART_CHAR_MAP = str.maketrans(
    {
        "\u2018": "'",
        "\u2019": "'",
        "\u201a": "'",
        "\u201b": "'",
        "\u201c": '"',
        "\u201d": '"',
        "\u201e": '"',
        "\u2013": "-",
        "\u2014": "-",
        "\u2015": "-",
        "\u00a0": " ",
    }
)

_NON_FACTUAL_VALUES = {
    "",
    "to be confirmed",
    "tbc",
    "tbd",
    "unknown",
    "none",
    "n/a",
    "na",
    "not specified",
    "not mentioned",
    "unspecified",
    "missing",
}

DEFAULT_MISSING_IMPACTS: dict[DimensionCategory, tuple[str, str]] = {
    "Deliverables": (
        "Core Deliverables",
        "Final outputs and artifact scope are unconfirmed, risking scope creep.",
    ),
    "Features": (
        "Functional Scope",
        "Required functionality and user workflows are not explicitly defined.",
    ),
    "Content Ownership": (
        "Copy, Media & Assets",
        "Unclear whether client or delivery team supplies text, images, and branding.",
    ),
    "Timeline": (
        "Schedule & Milestones",
        "Delivery dates and launch deadlines are unspecified, blocking resource planning.",
    ),
    "Constraints": (
        "Budget, Tech & Compliance",
        "Technical, budget, hosting, or platform constraints are not confirmed.",
    ),
    "Definition of Done": (
        "Acceptance Criteria",
        "No sign-off criteria or testing standards were provided to close the project.",
    ),
}


@dataclass(frozen=True)
class GroundingResult:
    """Output of Stage 3 deterministic quote verification."""

    confirmed: list[GroundedConfirmedItem]
    unclear: list[GroundedUnclearItem]
    missing: list[MissingItem]
    questions: list[ClarifyingQuestion]
    quotes_verified: int
    hallucinations_blocked: int
    grounding_rate: float


def _normalize_typography(text: str) -> str:
    return text.translate(_SMART_CHAR_MAP)


def _build_whitespace_normalized(raw_text: str) -> tuple[str, list[int]]:
    """Normalize smart punctuation, lowercase, and collapse whitespace with index mapping."""
    translated = _normalize_typography(raw_text)
    norm_chars: list[str] = []
    index_map: list[int] = []
    prev_space = True

    for idx, ch in enumerate(translated):
        if ch.isspace():
            if not prev_space:
                norm_chars.append(" ")
                index_map.append(idx)
                prev_space = True
        else:
            lowered = ch.lower()
            # Keep 1-to-1 character mapping even if Unicode lowercasing expands rare chars
            norm_chars.append(lowered[0])
            index_map.append(idx)
            prev_space = False

    if norm_chars and norm_chars[-1] == " ":
        norm_chars.pop()
        index_map.pop()

    return "".join(norm_chars), index_map


def _build_alnum_normalized(raw_text: str) -> tuple[str, list[int]]:
    """Normalize to lowercase alphanumeric tokens separated by single spaces with index mapping."""
    translated = _normalize_typography(raw_text)
    norm_chars: list[str] = []
    index_map: list[int] = []
    prev_space = True

    for idx, ch in enumerate(translated):
        if ch.isalnum():
            lowered = ch.lower()
            norm_chars.append(lowered[0])
            index_map.append(idx)
            prev_space = False
        else:
            if not prev_space:
                norm_chars.append(" ")
                index_map.append(idx)
                prev_space = True

    if norm_chars and norm_chars[-1] == " ":
        norm_chars.pop()
        index_map.pop()

    return "".join(norm_chars), index_map


def _find_best_span(
    haystack: str, needle: str, used_ranges: Iterable[tuple[int, int]]
) -> int:
    """Find first non-overlapping word-bounded occurrence if available, else first valid match."""
    if not needle:
        return -1
    first_match = -1
    start = 0
    used = list(used_ranges)
    while True:
        idx = haystack.find(needle, start)
        if idx == -1:
            return first_match
        end = idx + len(needle)
        left_ok = idx == 0 or not (needle[0].isalnum() and haystack[idx - 1].isalnum())
        right_ok = end == len(haystack) or not (
            needle[-1].isalnum() and haystack[end].isalnum()
        )
        if left_ok and right_ok:
            if first_match == -1:
                first_match = idx
            overlaps = any(
                not (end <= u_start or idx >= u_end) for u_start, u_end in used
            )
            if not overlaps:
                return idx
        start = idx + 1


def _find_word_bounded_span(
    norm_haystack: str,
    norm_needle: str,
    index_map: list[int],
    used_ranges: Iterable[tuple[int, int]],
) -> tuple[int, int] | None:
    """Find norm_needle inside norm_haystack respecting token boundaries."""
    if not norm_needle:
        return None
    first_valid: tuple[int, int] | None = None
    used = list(used_ranges)
    start = 0

    while True:
        idx = norm_haystack.find(norm_needle, start)
        if idx == -1:
            return first_valid
        end = idx + len(norm_needle)

        left_ok = idx == 0 or not (
            norm_needle[0].isalnum() and norm_haystack[idx - 1].isalnum()
        )
        right_ok = end == len(norm_haystack) or not (
            norm_needle[-1].isalnum() and norm_haystack[end].isalnum()
        )

        if left_ok and right_ok and end - 1 < len(index_map):
            orig_start = index_map[idx]
            orig_end = index_map[end - 1] + 1
            if first_valid is None:
                first_valid = (orig_start, orig_end)
            overlaps = any(
                not (orig_end <= u_start or orig_start >= u_end)
                for u_start, u_end in used
            )
            if not overlaps:
                return (orig_start, orig_end)

        start = idx + 1


def locate_quote(
    raw_text: str,
    quote: str,
    used_ranges: list[tuple[int, int]] | None = None,
) -> tuple[int, int] | None:
    """
    Two-pass deterministic substring grounder against raw_text.

    Pass 1: Exact literal match, then case-insensitive literal match.
    Pass 2: Whitespace-normalized match, then punctuation/alnum-normalized match
            with exact character index mapping back to raw_text.
    """
    if not raw_text or not quote or not quote.strip():
        return None

    used = used_ranges or []
    stripped_quote = quote.strip()

    # Pass 1a: Exact match
    idx = _find_best_span(raw_text, quote, used)
    if idx != -1:
        return (idx, idx + len(quote))

    if stripped_quote != quote:
        idx = _find_best_span(raw_text, stripped_quote, used)
        if idx != -1:
            return (idx, idx + len(stripped_quote))

    # Pass 1b: Case-insensitive literal match (only when length-preserving)
    raw_lower = raw_text.lower()
    quote_lower = stripped_quote.lower()
    if len(raw_lower) == len(raw_text) and len(quote_lower) == len(stripped_quote):
        idx = _find_best_span(raw_lower, quote_lower, used)
        if idx != -1:
            return (idx, idx + len(stripped_quote))

    # Pass 2a: Whitespace + smart-punctuation normalized search
    norm_ws_text, ws_map = _build_whitespace_normalized(raw_text)
    norm_ws_quote, _ = _build_whitespace_normalized(stripped_quote)
    if norm_ws_quote:
        span = _find_word_bounded_span(norm_ws_text, norm_ws_quote, ws_map, used)
        if span is not None:
            return span

    # Pass 2b: Punctuation & whitespace normalized (alnum tokens) search
    norm_alnum_text, alnum_map = _build_alnum_normalized(raw_text)
    norm_alnum_quote, _ = _build_alnum_normalized(stripped_quote)
    alnum_count = sum(1 for ch in norm_alnum_quote if ch.isalnum())
    if alnum_count >= 2 and norm_alnum_quote:
        span = _find_word_bounded_span(
            norm_alnum_text, norm_alnum_quote, alnum_map, used
        )
        if span is not None:
            return span

    return None


def _is_non_factual_claim(value: str) -> bool:
    cleaned = re.sub(r"\s+", " ", value.strip().lower())
    return cleaned in _NON_FACTUAL_VALUES


def ground_extraction(
    raw_text: str, extraction: GeminiExtractionOutput
) -> GroundingResult:
    """
    Execute Stage 3 deterministic verification on Stage 2 extraction.

    Hard Rule: Any confirmed or unclear claim whose source_quote cannot be
    mathematically located in raw_text is stripped, increments
    hallucinations_blocked, and downgrades the corresponding field to
    'To be confirmed' (missing).
    """
    grounded_confirmed: list[GroundedConfirmedItem] = []
    grounded_unclear: list[GroundedUnclearItem] = []
    missing_items: list[MissingItem] = list(extraction.missing)

    used_ranges: list[tuple[int, int]] = []
    stripped_confirmed_ids: dict[str, tuple[DimensionCategory, str]] = {}
    stripped_unclear_ids: set[str] = set()
    hallucinations_blocked = 0

    for item in extraction.confirmed:
        if _is_non_factual_claim(item.value):
            hallucinations_blocked += 1
            stripped_confirmed_ids[item.id] = (item.category, item.label)
            continue

        span = locate_quote(raw_text, item.source_quote, used_ranges)
        if span is None:
            hallucinations_blocked += 1
            stripped_confirmed_ids[item.id] = (item.category, item.label)
            continue

        start_idx, end_idx = span
        used_ranges.append(span)
        grounded_confirmed.append(
            GroundedConfirmedItem(
                id=item.id,
                category=item.category,
                label=item.label,
                value=item.value,
                source_quote=raw_text[start_idx:end_idx],
                start_idx=start_idx,
                end_idx=end_idx,
                verified=True,
            )
        )

    for item in extraction.unclear:
        span = locate_quote(raw_text, item.source_quote, used_ranges)
        if span is None:
            hallucinations_blocked += 1
            stripped_unclear_ids.add(item.id)
            continue

        start_idx, end_idx = span
        used_ranges.append(span)
        grounded_unclear.append(
            GroundedUnclearItem(
                id=item.id,
                category=item.category,
                term=item.term,
                reason=item.reason,
                source_quote=raw_text[start_idx:end_idx],
                start_idx=start_idx,
                end_idx=end_idx,
                verified=True,
            )
        )

    # Downgrade any stripped confirmed claims into Missing items if that category
    # no longer has a verified confirmed claim for that label.
    confirmed_categories = {item.category for item in grounded_confirmed}
    existing_missing_keys = {(m.category, m.label.lower()) for m in missing_items}
    downgraded_links: dict[str, str] = {}

    for item_id, (category, label) in stripped_confirmed_ids.items():
        if (category, label.lower()) not in existing_missing_keys:
            downgraded_id = f"miss-downgraded-{len(missing_items) + 1}"
            missing_items.append(
                MissingItem(
                    id=downgraded_id,
                    category=category,
                    label=label,
                    impact=(
                        f"Downgraded to 'To be confirmed' because extracted claim could "
                        f"not be grounded verbatim in the client request."
                    ),
                )
            )
            existing_missing_keys.add((category, label.lower()))
            downgraded_links[item_id] = downgraded_id

    # Guarantee all omitted dimensions resolve explicitly in Missing when unconfirmed
    existing_missing_categories = {m.category for m in missing_items}
    for category in DIMENSIONS:
        if (
            category not in confirmed_categories
            and category not in existing_missing_categories
        ):
            default_label, default_impact = DEFAULT_MISSING_IMPACTS[category]
            missing_items.append(
                MissingItem(
                    id=f"miss-auto-{category.lower().replace(' ', '-')}",
                    category=category,
                    label=default_label,
                    impact=default_impact,
                )
            )

    # Filter/sanitize questions linked to stripped hallucinated claims so no
    # hallucinated detail leaks into clarifying questions.
    surviving_ids = (
        {c.id for c in grounded_confirmed}
        | {u.id for u in grounded_unclear}
        | {m.id for m in missing_items}
    )
    sanitized_questions: list[ClarifyingQuestion] = []
    for q in extraction.questions:
        if q.linked_item_id in stripped_confirmed_ids:
            category, label = stripped_confirmed_ids[q.linked_item_id]
            target_missing_id = downgraded_links.get(
                q.linked_item_id, f"miss-auto-{category.lower().replace(' ', '-')}"
            )
            sanitized_questions.append(
                ClarifyingQuestion(
                    id=q.id,
                    priority="High",
                    question=f"Could you confirm the exact requirements for {label} ({category})?",
                    linked_item_id=target_missing_id,
                )
            )
        elif q.linked_item_id in stripped_unclear_ids:
            continue
        elif q.linked_item_id in surviving_ids:
            sanitized_questions.append(q)
        else:
            # Drop questions referencing unrecognized/orphan item IDs
            continue

    quotes_verified = len(grounded_confirmed) + len(grounded_unclear)
    # After Stage 3 strips every ungrounded claim, 100% of returned quotes are grounded.
    grounding_rate = 100.0

    return GroundingResult(
        confirmed=grounded_confirmed,
        unclear=grounded_unclear,
        missing=missing_items,
        questions=sanitized_questions,
        quotes_verified=quotes_verified,
        hallucinations_blocked=hallucinations_blocked,
        grounding_rate=grounding_rate,
    )
