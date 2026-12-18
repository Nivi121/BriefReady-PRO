"""Stage 2: Strict Schema Extraction via Google Gemini 2.5 Flash Structured Outputs."""

from __future__ import annotations

import os
import re
from typing import Literal

from .grounder import DEFAULT_MISSING_IMPACTS
from .risk_engine import is_negated_match
from .schemas import (
    DIMENSIONS,
    ClarifyingQuestion,
    GeminiExtractionOutput,
    MissingItem,
    RawConfirmedItem,
    RawUnclearItem,
)

GEMINI_MODEL = "gemini-2.5-flash"

SYSTEM_INSTRUCTION = """You are a strict, zero-hallucination requirements extraction engine for BriefReady Pro.

GOLDEN RULE (ZERO SILENT ASSUMPTIONS):
- NEVER invent, infer, extrapolate, or guess ANY project detail that the client did not explicitly write.
- Every item in `confirmed` and `unclear` MUST include a `source_quote` that is an EXACT, VERBATIM substring copied from the user's input text.
- If a dimension is not explicitly stated, DO NOT guess it — add it to `missing` instead.

Extract across EXACTLY these 6 categories:
1. "Deliverables" (concrete artifacts requested: website, mobile app, landing page, checkout flow, etc.)
2. "Features" (specific functional capabilities: user login, admin dashboard, Stripe checkout, contact form, etc.)
3. "Content Ownership" (who provides copy, images, branding, product data, translations)
4. "Timeline" (explicit dates, deadlines, milestones, or vague urgency terms)
5. "Constraints" (budget, tech stack, platform, hosting, compliance, page-count limits)
6. "Definition of Done" (acceptance criteria, testing, QA, browser support, handover, sign-off)

CLASSIFICATION RULES:
- `confirmed`: Explicit, concrete, verifiable requirements with zero ambiguity. Do NOT put vague/subjective words into `confirmed`.
- `unclear`: Ambiguous, subjective, or underspecified phrases that require client definition. Always flag subjective terms such as "modern", "simple", "clean", "ASAP", "quickly", "soon", "nice", "professional", "user-friendly", "responsive" (if unquantified), or partial dates (e.g. "next month", "by Friday" without a date).
- `missing`: Every dimension from the 6 categories that lacks confirmed scope or has critical unstated sub-requirements.
- `questions`: Short, concrete, risk-prioritized ("High" | "Medium" | "Low") clarifying questions linked via `linked_item_id` to an item ID in `unclear` or `missing`.

Do not include PII re-guessing; preserve placeholder tokens like [EMAIL_1] or [PERSON_1] verbatim if they appear in a quote."""


class ExtractionConfigError(RuntimeError):
    """Raised when Gemini API credentials are missing and offline fallback is disabled."""


class ExtractionTimeoutError(TimeoutError):
    """Raised when the Gemini API request exceeds the configured timeout."""


class ExtractionUpstreamError(RuntimeError):
    """Raised when the Gemini API returns an error or malformed payload."""


def build_empty_extraction() -> GeminiExtractionOutput:
    """Return a clean all-missing extraction for empty or whitespace-only inputs."""
    missing: list[MissingItem] = []
    questions: list[ClarifyingQuestion] = []
    for idx, category in enumerate(DIMENSIONS, start=1):
        label, impact = DEFAULT_MISSING_IMPACTS[category]
        m_id = f"miss-{idx}"
        missing.append(
            MissingItem(id=m_id, category=category, label=label, impact=impact)
        )
        questions.append(
            ClarifyingQuestion(
                id=f"q-{idx}",
                priority="High" if category in ("Deliverables", "Timeline") else "Medium",
                question=f"What are the specific requirements for {category} ({label})?",
                linked_item_id=m_id,
            )
        )
    return GeminiExtractionOutput(
        confirmed=[], unclear=[], missing=missing, questions=questions
    )


def deterministic_offline_extract(raw_text: str) -> GeminiExtractionOutput:
    """
    Zero-hallucination deterministic extractor used ONLY when explicitly enabled
    via ALLOW_OFFLINE_FALLBACK=true and GEMINI_API_KEY is absent.
    """
    if not raw_text.strip():
        return build_empty_extraction()

    confirmed: list[RawConfirmedItem] = []
    unclear: list[RawUnclearItem] = []
    missing: list[MissingItem] = []
    questions: list[ClarifyingQuestion] = []

    # Concrete deliverables
    deliverable_patterns = [
        (r"\be[\s-]?com+erce\s+site\b|\becomerce\s+site\b", "E-Commerce Site", "E-commerce website"),
        (r"\bwebsite\b", "Website", "Website"),
        (r"\bweb\s+app\b", "Web Application", "Web application"),
        (r"\blanding\s+page\b", "Landing Page", "Landing page"),
        (r"\bmobile\s+app\b", "Mobile App", "Mobile app"),
        (r"\bportfolio\b", "Portfolio Site", "Portfolio"),
    ]
    for pat, label, val in deliverable_patterns:
        m = re.search(pat, raw_text, flags=re.IGNORECASE)
        if m:
            confirmed.append(
                RawConfirmedItem(
                    id=f"conf-deliv-{len(confirmed) + 1}",
                    category="Deliverables",
                    label=label,
                    value=val,
                    source_quote=m.group(0),
                )
            )

    # Concrete features
    feature_patterns = [
        (r"\buser\s+login\b|\blogin\b", "Authentication", "User login"),
        (r"\bauthentication\b", "Authentication", "User authentication"),
        (r"\badmin\s+dashboard\b|\bdashboard\b", "Admin Dashboard", "Admin dashboard"),
        (r"\bstripe(?:\s+checkout)?\b", "Payments", "Stripe checkout"),
        (r"\bcheckout\b", "Checkout", "Checkout flow"),
        (r"\bshopping\s+cart\b", "Shopping Cart", "Shopping cart"),
        (r"\bprod[u]?ct\s+catalog\b", "Product Catalog", "Product catalog"),
        (r"\bcontact\s+form\b", "Contact Form", "Contact form"),
        (r"\bmulti[\s-]?vendor\b", "Marketplace", "Multi-vendor support"),
        (r"\breal[\s-]?time\s+chat\b", "Real-Time Chat", "Real-time chat"),
        (r"\bai\s+chatbot\b|\bchatbot\b", "AI Chatbot", "AI chatbot"),
        (r"\brole[\s-]?based\b", "Access Control", "Role-based permissions"),
    ]
    for pat, label, val in feature_patterns:
        m = re.search(pat, raw_text, flags=re.IGNORECASE)
        if m and not is_negated_match(raw_text, m.start()):
            confirmed.append(
                RawConfirmedItem(
                    id=f"conf-feat-{len(confirmed) + 1}",
                    category="Features",
                    label=label,
                    value=val,
                    source_quote=m.group(0),
                )
            )

    # Concrete constraints
    constraint_patterns = [
        (r"\b(?:1[\s-]?page|one[\s-]?page|single[\s-]?page)\b", "Page Count", "1-page layout"),
        (r"(?:(?:USD|EUR|GBP|INR)\s?|[$€£₹]\s?)\d[\d,]*(?:\.\d{1,2})?(?:[kKmM])?\b", "Budget Cap", "Explicit budget figure"),
    ]
    for pat, label, val in constraint_patterns:
        m = re.search(pat, raw_text, flags=re.IGNORECASE)
        if m:
            quote = m.group(0)
            confirmed.append(
                RawConfirmedItem(
                    id=f"conf-const-{len(confirmed) + 1}",
                    category="Constraints",
                    label=label,
                    value=quote if label == "Budget Cap" else val,
                    source_quote=quote,
                )
            )

    # Concrete timelines (explicit Month Day, Year or Month Day)
    timeline_match = re.search(
        r"\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:,?\s+\d{4})?\b",
        raw_text,
        flags=re.IGNORECASE,
    )
    if timeline_match:
        quote = timeline_match.group(0)
        confirmed.append(
            RawConfirmedItem(
                id="conf-time-1",
                category="Timeline",
                label="Target Date",
                value=quote,
                source_quote=quote,
            )
        )

    # Concrete content ownership
    content_match = re.search(
        r"\b(?:we|our\s+team|client)\s+(?:will\s+)?(?:provide|supply|send)\s+(?:all\s+)?(?:copy|content|text|images|photos|branding)(?:\s+and\s+(?:copy|content|text|images|photos|branding))?\b",
        raw_text,
        flags=re.IGNORECASE,
    )
    if content_match:
        quote = content_match.group(0)
        confirmed.append(
            RawConfirmedItem(
                id="conf-content-1",
                category="Content Ownership",
                label="Client-Supplied Content",
                value=quote,
                source_quote=quote,
            )
        )

    # Concrete Definition of Done / QA criteria
    dod_match = re.search(
        r"\b(?:WCAG\s+AA(?:\s+checks)?|mobile\s+(?:Safari\s+)?QA|automated\s+tests|unit\s+tests|sign-?off\s+after\s+QA)\b",
        raw_text,
        flags=re.IGNORECASE,
    )
    if dod_match:
        quote = dod_match.group(0)
        confirmed.append(
            RawConfirmedItem(
                id="conf-dod-1",
                category="Definition of Done",
                label="QA & Acceptance",
                value=quote,
                source_quote=quote,
            )
        )

    # Subjective / vague cues -> Unclear
    unclear_patterns = [
        (r"\bmodern\b", "Features", "Subjective aesthetic term with no design reference or brand guide."),
        (r"\bsimple\b", "Constraints", "Relative complexity term that conflicts if multi-screen features are needed."),
        (r"\bclean(?:\s+look)?\b", "Features", "Subjective visual style without examples or UI guidelines."),
        (r"\bquickly\b|\bquick\b", "Timeline", "No concrete launch date, sprint count, or target week specified."),
        (r"\basap\b", "Timeline", "Urgency stated without an actual calendar deadline."),
        (r"\bsoon\b", "Timeline", "Ambiguous timeframe with no delivery date."),
        (r"\blow[\s-]?budget\b|\bcheap(?:ly)?\b|\bkinda\s+tight\b", "Constraints", "Budget tier stated without a firm approved range."),
        (r"\bidk\s+if\s+shopify\s+or\s+custom\s+yet\b", "Constraints", "Platform architecture undecided between Shopify and custom build."),
        (r"\bnot\s+sure\s+who\s+writes\s+it\b|\bmaybe\s+later\b", "Content Ownership", "Content and branding ownership not yet assigned."),
        (r"\blmk\s+when\s+u\s+can\s+start\b", "Timeline", "Start date and launch target remain open-ended."),
    ]
    for pat, category, reason in unclear_patterns:
        m = re.search(pat, raw_text, flags=re.IGNORECASE)
        if m:
            u_id = f"unc-{len(unclear) + 1}"
            quote = m.group(0)
            unclear.append(
                RawUnclearItem(
                    id=u_id,
                    category=category,  # type: ignore[arg-type]
                    term=quote,
                    reason=reason,
                    source_quote=quote,
                )
            )
            questions.append(
                ClarifyingQuestion(
                    id=f"q-unc-{len(questions) + 1}",
                    priority="High" if category == "Timeline" else "Medium",
                    question=f'What specific criteria or target do you mean by "{quote}" ({category})?',
                    linked_item_id=u_id,
                )
            )

    confirmed_cats = {c.category for c in confirmed}
    for category in DIMENSIONS:
        if category not in confirmed_cats:
            label, impact = DEFAULT_MISSING_IMPACTS[category]
            m_id = f"miss-{len(missing) + 1}"
            missing.append(
                MissingItem(id=m_id, category=category, label=label, impact=impact)
            )
            questions.append(
                ClarifyingQuestion(
                    id=f"q-miss-{len(questions) + 1}",
                    priority="High" if category in ("Deliverables", "Timeline", "Content Ownership") else "Medium",
                    question=f"Could you clarify {label} under {category}?",
                    linked_item_id=m_id,
                )
            )

    return GeminiExtractionOutput(
        confirmed=confirmed, unclear=unclear, missing=missing, questions=questions
    )


def extract_with_gemini(
    raw_text: str,
    api_key: str | None = None,
    timeout_seconds: float | None = None,
) -> tuple[GeminiExtractionOutput, Literal["gemini", "offline_fallback", "empty_input"]]:
    """
    Run Stage 2 structured extraction via Gemini 2.5 Flash.

    Returns (GeminiExtractionOutput, execution_mode).
    """
    if not raw_text or not raw_text.strip():
        return build_empty_extraction(), "empty_input"

    resolved_key = (api_key or os.getenv("GEMINI_API_KEY", "")).strip()
    if resolved_key == "your_gemini_api_key_here":
        resolved_key = ""

    allow_fallback = os.getenv("ALLOW_OFFLINE_FALLBACK", "false").lower() in (
        "1",
        "true",
        "yes",
    )

    if not resolved_key:
        if allow_fallback:
            return deterministic_offline_extract(raw_text), "offline_fallback"
        raise ExtractionConfigError(
            "GEMINI_API_KEY is not configured. Set GEMINI_API_KEY in backend/.env "
            "or enable ALLOW_OFFLINE_FALLBACK=true for local offline mode."
        )

    timeout = timeout_seconds or float(os.getenv("GEMINI_TIMEOUT_SECONDS", "15.0"))

    try:
        from google import genai
        from google.genai import types
    except ImportError as exc:
        if allow_fallback:
            return deterministic_offline_extract(raw_text), "offline_fallback"
        raise ExtractionConfigError(
            "google-genai SDK is not installed. Run `pip install google-genai`."
        ) from exc

    client = genai.Client(
        api_key=resolved_key,
        http_options=types.HttpOptions(timeout=max(1000, int(timeout * 1000))),
    )

    try:
        response = client.models.generate_content(
            model=GEMINI_MODEL,
            contents=f"CLIENT PROJECT REQUEST:\n\"\"\"\n{raw_text}\n\"\"\"",
            config=types.GenerateContentConfig(
                system_instruction=SYSTEM_INSTRUCTION,
                response_mime_type="application/json",
                response_schema=GeminiExtractionOutput,
                temperature=0.0,
            ),
        )
    except TimeoutError as exc:
        raise ExtractionTimeoutError(
            f"Gemini API request timed out after {timeout:.1f}s."
        ) from exc
    except Exception as exc:
        msg = str(exc)
        if "timeout" in msg.lower() or "timed out" in msg.lower():
            raise ExtractionTimeoutError(
                f"Gemini API request timed out after {timeout:.1f}s."
            ) from exc
        raise ExtractionUpstreamError(f"Gemini API extraction failed: {msg}") from exc

    if getattr(response, "parsed", None) is not None:
        parsed = response.parsed
        if isinstance(parsed, GeminiExtractionOutput):
            return parsed, "gemini"
        return GeminiExtractionOutput.model_validate(parsed), "gemini"

    if getattr(response, "text", None):
        return GeminiExtractionOutput.model_validate_json(response.text), "gemini"

    raise ExtractionUpstreamError("Gemini API returned an empty structured response.")
