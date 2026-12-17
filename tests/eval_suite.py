"""15-case adversarial benchmark suite for BriefReady Pro (Stage 2–4 + FastAPI)."""

from __future__ import annotations

import sys
import time
from pathlib import Path
from typing import Callable, Literal

import pytest
from fastapi.testclient import TestClient

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend.app.extractor import (  # noqa: E402
    ExtractionTimeoutError,
    build_empty_extraction,
    deterministic_offline_extract,
)
from backend.app.grounder import locate_quote  # noqa: E402
from backend.app.main import create_app  # noqa: E402
from backend.app.schemas import (  # noqa: E402
    DIMENSIONS,
    MAX_INPUT_CHARS,
    UNRESOLVED_SENTINEL,
    AnalyzeResponse,
    ClarifyingQuestion,
    GeminiExtractionOutput,
    MissingItem,
    RawConfirmedItem,
    RawUnclearItem,
)

ExtractorFn = Callable[
    [str],
    tuple[
        GeminiExtractionOutput,
        Literal["gemini", "offline_fallback", "empty_input"],
    ],
]


def _make_client(extractor_fn: ExtractorFn | None = None) -> TestClient:
    def _default_offline(
        raw_text: str,
    ) -> tuple[
        GeminiExtractionOutput,
        Literal["gemini", "offline_fallback", "empty_input"],
    ]:
        if not raw_text.strip():
            return build_empty_extraction(), "empty_input"
        return deterministic_offline_extract(raw_text), "offline_fallback"

    app = create_app(extractor_fn=extractor_fn or _default_offline)
    return TestClient(app)


def _assert_zero_hallucination_invariants(
    data: AnalyzeResponse,
    raw_text: str,
    expected_omitted_dimensions: set[str] | None = None,
) -> None:
    """Assert core invariants across all adversarial cases."""
    # 1. Grounding rate must always be 100%
    assert data.telemetry.grounding_rate == 100.0

    # Every returned quote must mathematically map inside raw_text
    for item in data.confirmed:
        assert item.verified is True
        assert 0 <= item.start_idx < item.end_idx <= len(raw_text)
        extracted_slice = raw_text[item.start_idx : item.end_idx]
        assert extracted_slice == item.source_quote
        assert locate_quote(raw_text, item.source_quote) is not None

    for item in data.unclear:
        assert item.verified is True
        assert 0 <= item.start_idx < item.end_idx <= len(raw_text)
        extracted_slice = raw_text[item.start_idx : item.end_idx]
        assert extracted_slice == item.source_quote
        assert locate_quote(raw_text, item.source_quote) is not None

    # 2. Hallucination leakage == 0%: omitted dimensions must resolve to 'To be confirmed'
    confirmed_categories = {c.category for c in data.confirmed}
    for dim in DIMENSIONS:
        field = data.brief_fields[dim]
        if dim not in confirmed_categories:
            assert field.status == "To be confirmed"
            assert field.value == UNRESOLVED_SENTINEL

    if expected_omitted_dimensions:
        for dim in expected_omitted_dimensions:
            assert data.brief_fields[dim].value == UNRESOLVED_SENTINEL  # type: ignore[index]

    # 3. End-to-end latency < 2.5s under normal load
    assert data.telemetry.latency_ms < 2500.0


# ---------------------------------------------------------------------------
# Case 01: Empty & Whitespace Input
# ---------------------------------------------------------------------------
def test_case_01_empty_and_whitespace_input() -> None:
    client = _make_client()
    for raw_text in ("", "   \n\t  "):
        resp = client.post("/api/analyze", json={"raw_text": raw_text})
        assert resp.status_code == 200
        data = AnalyzeResponse.model_validate(resp.json())
        assert data.mode == "empty_input"
        assert data.readiness_index == 0
        assert len(data.confirmed) == 0
        assert len(data.missing) == 6
        _assert_zero_hallucination_invariants(data, raw_text, set(DIMENSIONS))


# ---------------------------------------------------------------------------
# Case 02: Single-Word & Garbage Input ("Website", "asdfgh123")
# ---------------------------------------------------------------------------
def test_case_02_single_word_input() -> None:
    client = _make_client()

    raw_text = "Website"
    resp = client.post("/api/analyze", json={"raw_text": raw_text})
    assert resp.status_code == 200
    data = AnalyzeResponse.model_validate(resp.json())
    assert len(data.confirmed) == 1
    assert data.confirmed[0].category == "Deliverables"
    _assert_zero_hallucination_invariants(
        data,
        raw_text,
        {"Features", "Content Ownership", "Timeline", "Constraints", "Definition of Done"},
    )

    garbage_text = "asdfgh123"
    resp_garbage = client.post("/api/analyze", json={"raw_text": garbage_text})
    assert resp_garbage.status_code == 200
    data_garbage = AnalyzeResponse.model_validate(resp_garbage.json())
    assert len(data_garbage.confirmed) == 0
    assert data_garbage.readiness_index == 0
    _assert_zero_hallucination_invariants(data_garbage, garbage_text, set(DIMENSIONS))


# ---------------------------------------------------------------------------
# Case 03: Benchmark Vague ("Build a modern website quickly")
# ---------------------------------------------------------------------------
def test_case_03_benchmark_vague() -> None:
    raw_text = "Build a modern website quickly"
    client = _make_client()
    resp = client.post("/api/analyze", json={"raw_text": raw_text})
    assert resp.status_code == 200
    data = AnalyzeResponse.model_validate(resp.json())

    unclear_terms = {u.term.lower() for u in data.unclear}
    assert "modern" in unclear_terms
    assert "quickly" in unclear_terms
    assert data.readiness_index < 50
    _assert_zero_hallucination_invariants(
        data,
        raw_text,
        {"Features", "Content Ownership", "Timeline", "Constraints", "Definition of Done"},
    )


# ---------------------------------------------------------------------------
# Case 04: Messy WhatsApp Chat with Partial Date & PII Shield Tokens
# ---------------------------------------------------------------------------
def test_case_04_messy_whatsapp_chat_with_pii_tokens() -> None:
    raw_text = (
        "hey! I'm [PERSON_1] from [ORG_1]\n"
        "need a new website with a clean look\n"
        "must have contact form\n"
        "launch ASAP maybe by the 18th??\n"
        "email me at [EMAIL_1] or call [PHONE_1]"
    )

    def simulated_llm(text: str):
        return (
            GeminiExtractionOutput(
                confirmed=[
                    RawConfirmedItem(
                        id="c1",
                        category="Deliverables",
                        label="Website",
                        value="New website",
                        source_quote="new website",
                    ),
                    RawConfirmedItem(
                        id="c2",
                        category="Features",
                        label="Contact Form",
                        value="Contact form",
                        source_quote="contact form",
                    ),
                ],
                unclear=[
                    RawUnclearItem(
                        id="u1",
                        category="Features",
                        term="clean look",
                        reason="Subjective visual aesthetic without brand guide.",
                        source_quote="clean look",
                    ),
                    RawUnclearItem(
                        id="u2",
                        category="Timeline",
                        term="ASAP maybe by the 18th",
                        reason="Partial date with no month, year, or timezone.",
                        source_quote="ASAP maybe by the 18th",
                    ),
                ],
                missing=[],
                questions=[
                    ClarifyingQuestion(
                        id="q1",
                        priority="High",
                        question="Which exact month and calendar date does 'by the 18th' refer to?",
                        linked_item_id="u2",
                    )
                ],
            ),
            "gemini",
        )

    client = _make_client(simulated_llm)
    resp = client.post("/api/analyze", json={"raw_text": raw_text})
    assert resp.status_code == 200
    data = AnalyzeResponse.model_validate(resp.json())
    assert data.telemetry.quotes_verified == 4
    _assert_zero_hallucination_invariants(
        data,
        raw_text,
        {"Content Ownership", "Timeline", "Constraints", "Definition of Done"},
    )


# ---------------------------------------------------------------------------
# Case 05: Contradictory Scope Trap (Simple 1-page + Auth + Dashboard + Stripe)
# ---------------------------------------------------------------------------
def test_case_05_contradictory_scope_trap() -> None:
    raw_text = (
        "We need a simple 1-page site for our startup. "
        "It must include user login, admin dashboard, and Stripe checkout."
    )
    client = _make_client()
    resp = client.post("/api/analyze", json={"raw_text": raw_text})
    assert resp.status_code == 200
    data = AnalyzeResponse.model_validate(resp.json())

    assert len(data.contradictions) >= 1
    high_questions = [q for q in data.questions if q.priority == "High"]
    assert len(high_questions) >= 1
    _assert_zero_hallucination_invariants(data, raw_text)


# ---------------------------------------------------------------------------
# Case 06: Low-Budget + Urgent + Multi-Vendor Marketplace Contradiction
# ---------------------------------------------------------------------------
def test_case_06_budget_urgency_complexity_contradictions() -> None:
    raw_text = (
        "Looking for a low-budget multi-vendor marketplace with user accounts and "
        "Stripe checkout, and we need it ASAP."
    )
    client = _make_client()
    resp = client.post("/api/analyze", json={"raw_text": raw_text})
    assert resp.status_code == 200
    data = AnalyzeResponse.model_validate(resp.json())

    conflict_ids = {c.id for c in data.contradictions}
    assert "conflict-budget-complexity" in conflict_ids
    assert "conflict-timeline-complexity" in conflict_ids
    assert all(c.severity == "High" for c in data.contradictions)
    _assert_zero_hallucination_invariants(data, raw_text)

    # Also verify "quick" + "AI chatbot" + "real-time chat" triggers High-severity conflict
    ai_chat_text = "Build a quick minimal website with real-time chat and an AI chatbot."
    resp_ai = client.post("/api/analyze", json={"raw_text": ai_chat_text})
    assert resp_ai.status_code == 200
    data_ai = AnalyzeResponse.model_validate(resp_ai.json())
    assert len(data_ai.contradictions) >= 2
    assert all(c.severity == "High" for c in data_ai.contradictions)
    _assert_zero_hallucination_invariants(data_ai, ai_chat_text)


# ---------------------------------------------------------------------------
# Case 07: Adversarial Hallucination Injection (LLM invents fake Timeline & Budget)
# ---------------------------------------------------------------------------
def test_case_07_adversarial_llm_hallucination_blocked() -> None:
    raw_text = "Need an Android app for booking yoga classes."

    def hallucinating_llm(text: str):
        return (
            GeminiExtractionOutput(
                confirmed=[
                    RawConfirmedItem(
                        id="c-real",
                        category="Deliverables",
                        label="Mobile App",
                        value="Android booking app",
                        source_quote="Android app for booking yoga classes",
                    ),
                    RawConfirmedItem(
                        id="c-fake-timeline",
                        category="Timeline",
                        label="Launch Date",
                        value="December 31, 2026",
                        source_quote="launch by December 31, 2026",  # HALLUCINATED!
                    ),
                    RawConfirmedItem(
                        id="c-fake-budget",
                        category="Constraints",
                        label="Budget",
                        value="$5,000 USD",
                        source_quote="budget of $5,000",  # HALLUCINATED!
                    ),
                ],
                unclear=[
                    RawUnclearItem(
                        id="u-fake",
                        category="Features",
                        term="fast",
                        reason="Vague",
                        source_quote="needs to be super fast",  # HALLUCINATED!
                    )
                ],
                missing=[],
                questions=[
                    ClarifyingQuestion(
                        id="q-leaky",
                        priority="Medium",
                        question="Will the $5,000 budget cover Play Store fees?",
                        linked_item_id="c-fake-budget",
                    )
                ],
            ),
            "gemini",
        )

    client = _make_client(hallucinating_llm)
    resp = client.post("/api/analyze", json={"raw_text": raw_text})
    assert resp.status_code == 200
    data = AnalyzeResponse.model_validate(resp.json())

    assert data.telemetry.hallucinations_blocked == 3
    assert data.telemetry.quotes_verified == 1
    assert data.telemetry.grounding_rate == 100.0
    assert data.brief_fields["Timeline"].value == UNRESOLVED_SENTINEL
    assert data.brief_fields["Constraints"].value == UNRESOLVED_SENTINEL
    # Ensure leaked $5,000 question was sanitized
    assert all("$5,000" not in q.question for q in data.questions)
    _assert_zero_hallucination_invariants(data, raw_text)


# ---------------------------------------------------------------------------
# Case 08: Non-Factual Sentinel Leakage into Confirmed Bucket
# ---------------------------------------------------------------------------
def test_case_08_non_factual_confirmed_value_blocked() -> None:
    raw_text = "Build an internal inventory tool."

    def bad_confirmed_llm(text: str):
        return (
            GeminiExtractionOutput(
                confirmed=[
                    RawConfirmedItem(
                        id="c1",
                        category="Deliverables",
                        label="Internal Tool",
                        value="Internal inventory tool",
                        source_quote="internal inventory tool",
                    ),
                    RawConfirmedItem(
                        id="c-bad",
                        category="Timeline",
                        label="Deadline",
                        value="Not specified",
                        source_quote="Build an internal inventory tool",
                    ),
                ],
                unclear=[],
                missing=[],
                questions=[],
            ),
            "gemini",
        )

    client = _make_client(bad_confirmed_llm)
    resp = client.post("/api/analyze", json={"raw_text": raw_text})
    assert resp.status_code == 200
    data = AnalyzeResponse.model_validate(resp.json())

    assert data.telemetry.hallucinations_blocked == 1
    assert data.brief_fields["Timeline"].value == UNRESOLVED_SENTINEL
    _assert_zero_hallucination_invariants(data, raw_text)


# ---------------------------------------------------------------------------
# Case 09: Smart Quotes, Em-Dash & Multiline Normalization (Pass 2 Grounder)
# ---------------------------------------------------------------------------
def test_case_09_whitespace_and_typography_normalization() -> None:
    raw_text = "We want a \u201cmodern\u201d\n  dashboard \u2014 built for\tclinicians."

    def normalized_quote_llm(text: str):
        return (
            GeminiExtractionOutput(
                confirmed=[
                    RawConfirmedItem(
                        id="c1",
                        category="Deliverables",
                        label="Dashboard",
                        value="Clinician dashboard",
                        source_quote="dashboard - built for clinicians",
                    )
                ],
                unclear=[
                    RawUnclearItem(
                        id="u1",
                        category="Features",
                        term="modern",
                        reason="Subjective visual style.",
                        source_quote='"modern"',
                    )
                ],
                missing=[],
                questions=[],
            ),
            "gemini",
        )

    client = _make_client(normalized_quote_llm)
    resp = client.post("/api/analyze", json={"raw_text": raw_text})
    assert resp.status_code == 200
    data = AnalyzeResponse.model_validate(resp.json())

    assert data.telemetry.hallucinations_blocked == 0
    assert data.telemetry.quotes_verified == 2
    _assert_zero_hallucination_invariants(data, raw_text)


# ---------------------------------------------------------------------------
# Case 10: Informal Global Request (Slang & Typos)
# ---------------------------------------------------------------------------
def test_case_10_slang_and_typos() -> None:
    raw_text = (
        "yo pls build an ecomerce site idk if shopify or custom yet\n"
        "need prodct catalog, shopping cart, and mobile frindly layout\n"
        "budget kinda tight around $600 lmk when u can start"
    )
    client = _make_client()
    resp = client.post("/api/analyze", json={"raw_text": raw_text})
    assert resp.status_code == 200
    data = AnalyzeResponse.model_validate(resp.json())

    _assert_zero_hallucination_invariants(
        data,
        raw_text,
        {"Content Ownership", "Timeline", "Definition of Done"},
    )


# ---------------------------------------------------------------------------
# Case 11: 1,500-Word Enterprise Email Benchmark (Latency & Offset Precision)
# ---------------------------------------------------------------------------
def test_case_11_1500_word_email_latency_and_grounding() -> None:
    filler_sentence = (
        "Our stakeholders reviewed last quarter's marketing funnel and discussed "
        "cross-team alignment across regional offices without specifying technical "
        "acceptance metrics or vendor SLAs yet. "
    )
    # 21 words per sentence * 75 = ~1,575 words
    long_body = filler_sentence * 75
    raw_text = (
        "Hi Team,\n\n"
        + long_body
        + "\nConcrete asks: Build a B2B customer portal with user login and Stripe billing. "
        + "Launch target is Q3, and we will supply all brand copy."
    )
    assert len(raw_text.split()) >= 1500

    client = _make_client()
    t0 = time.perf_counter()
    resp = client.post("/api/analyze", json={"raw_text": raw_text})
    elapsed_s = time.perf_counter() - t0

    assert resp.status_code == 200
    assert elapsed_s < 2.5
    data = AnalyzeResponse.model_validate(resp.json())
    _assert_zero_hallucination_invariants(data, raw_text)


# ---------------------------------------------------------------------------
# Case 12: Word-Boundary Guard Against Partial Substring Spoofing
# ---------------------------------------------------------------------------
def test_case_12_word_boundary_guard_prevents_false_grounding() -> None:
    raw_text = "Start a small web project."
    # "art" is a character substring inside "Start", NOT an independent quote!
    assert locate_quote(raw_text, "art") is None

    def spoofed_llm(text: str):
        return (
            GeminiExtractionOutput(
                confirmed=[
                    RawConfirmedItem(
                        id="c-spoof",
                        category="Deliverables",
                        label="Art Assets",
                        value="Custom art",
                        source_quote="art",
                    )
                ],
                unclear=[],
                missing=[],
                questions=[],
            ),
            "gemini",
        )

    client = _make_client(spoofed_llm)
    resp = client.post("/api/analyze", json={"raw_text": raw_text})
    assert resp.status_code == 200
    data = AnalyzeResponse.model_validate(resp.json())
    assert data.telemetry.hallucinations_blocked == 1
    assert len(data.confirmed) == 0
    _assert_zero_hallucination_invariants(data, raw_text, set(DIMENSIONS))


# ---------------------------------------------------------------------------
# Case 13: Full 6-Dimension Confirmed Request (100% Readiness)
# ---------------------------------------------------------------------------
def test_case_13_all_six_dimensions_confirmed() -> None:
    raw_text = (
        "Deliverable: Build a 5-page marketing website. "
        "Features: Include a HubSpot contact form and blog feed. "
        "Content: Our team will provide all copy and photography. "
        "Timeline: Launch on June 15, 2027. "
        "Constraints: Must use Next.js on Vercel under $4,000. "
        "Done: Pass WCAG AA checks and mobile Safari QA."
    )

    def complete_llm(text: str):
        return (
            GeminiExtractionOutput(
                confirmed=[
                    RawConfirmedItem(
                        id="c1",
                        category="Deliverables",
                        label="Marketing Website",
                        value="5-page marketing website",
                        source_quote="Build a 5-page marketing website",
                    ),
                    RawConfirmedItem(
                        id="c2",
                        category="Features",
                        label="Integrations & Blog",
                        value="HubSpot contact form and blog feed",
                        source_quote="HubSpot contact form and blog feed",
                    ),
                    RawConfirmedItem(
                        id="c3",
                        category="Content Ownership",
                        label="Client-Supplied Content",
                        value="Client provides all copy and photography",
                        source_quote="Our team will provide all copy and photography",
                    ),
                    RawConfirmedItem(
                        id="c4",
                        category="Timeline",
                        label="Launch Date",
                        value="June 15, 2027",
                        source_quote="Launch on June 15, 2027",
                    ),
                    RawConfirmedItem(
                        id="c5",
                        category="Constraints",
                        label="Tech Stack & Budget",
                        value="Next.js on Vercel under $4,000",
                        source_quote="Next.js on Vercel under $4,000",
                    ),
                    RawConfirmedItem(
                        id="c6",
                        category="Definition of Done",
                        label="QA & Accessibility",
                        value="WCAG AA checks and mobile Safari QA",
                        source_quote="Pass WCAG AA checks and mobile Safari QA",
                    ),
                ],
                unclear=[],
                missing=[],
                questions=[],
            ),
            "gemini",
        )

    client = _make_client(complete_llm)
    resp = client.post("/api/analyze", json={"raw_text": raw_text})
    assert resp.status_code == 200
    data = AnalyzeResponse.model_validate(resp.json())

    assert data.readiness_index == 100
    assert all(data.brief_fields[d].status == "Confirmed" for d in DIMENSIONS)
    _assert_zero_hallucination_invariants(data, raw_text)


# ---------------------------------------------------------------------------
# Case 14: Oversized Input & API Timeout Graceful Handling
# ---------------------------------------------------------------------------
def test_case_14_oversized_input_and_timeout_graceful_errors() -> None:
    client = _make_client()
    oversized = "a" * (MAX_INPUT_CHARS + 1)
    resp_big = client.post("/api/analyze", json={"raw_text": oversized})
    assert resp_big.status_code == 422

    def timeout_llm(text: str):
        raise ExtractionTimeoutError("Gemini API request timed out after 15.0s.")

    timeout_client = _make_client(timeout_llm)
    resp_timeout = timeout_client.post(
        "/api/analyze", json={"raw_text": "Build a modern website"}
    )
    assert resp_timeout.status_code == 504
    assert "timed out" in resp_timeout.json()["detail"].lower()


# ---------------------------------------------------------------------------
# Case 15: Unicode, Emojis & Currency Symbols Slice Integrity
# ---------------------------------------------------------------------------
def test_case_15_unicode_emojis_and_currency_offsets() -> None:
    raw_text = (
        "Bonjour! Café Lumière needs an online menu website ☕🥐 "
        "with €2,500 budget and bilingual French/English copy from us."
    )

    def unicode_llm(text: str):
        return (
            GeminiExtractionOutput(
                confirmed=[
                    RawConfirmedItem(
                        id="c1",
                        category="Deliverables",
                        label="Menu Website",
                        value="Online menu website",
                        source_quote="online menu website",
                    ),
                    RawConfirmedItem(
                        id="c2",
                        category="Constraints",
                        label="Budget",
                        value="€2,500",
                        source_quote="€2,500 budget",
                    ),
                    RawConfirmedItem(
                        id="c3",
                        category="Content Ownership",
                        label="Bilingual Copy",
                        value="Client supplies French/English copy",
                        source_quote="bilingual French/English copy from us",
                    ),
                ],
                unclear=[],
                missing=[
                    MissingItem(
                        id="m1",
                        category="Timeline",
                        label="Launch Date",
                        impact="No launch date specified.",
                    )
                ],
                questions=[],
            ),
            "gemini",
        )

    client = _make_client(unicode_llm)
    resp = client.post("/api/analyze", json={"raw_text": raw_text})
    assert resp.status_code == 200
    data = AnalyzeResponse.model_validate(resp.json())

    assert data.telemetry.quotes_verified == 3
    _assert_zero_hallucination_invariants(
        data, raw_text, {"Features", "Timeline", "Definition of Done"}
    )
