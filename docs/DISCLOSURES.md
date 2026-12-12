# BriefReady Pro — Disclosures, Limitations & Architecture Notes

## 1. System Architecture (4-Stage Neuro-Symbolic Pipeline)
BriefReady Pro combines LLM structured extraction with deterministic symbolic verification so no unstated project detail is silently invented:

1. **Stage 1 — Client-Side PII Shield (`frontend/src/utils/piiShield.ts`)**:
   - Runs locally in the browser *before* `POST /api/analyze`.
   - When enabled (`Protect Client Privacy: ON`, default), masks emails, phone numbers, personal introductions/honorifics, and company identifiers into reversible tokens (`[EMAIL_1]`, `[PHONE_1]`, `[PERSON_1]`, `[ORG_1]`).
   - Preserves an exact bidirectional character-offset segment table so character highlights align cleanly on the original client text after re-hydration.
2. **Stage 2 — Strict Schema Extraction (`backend/app/extractor.py`)**:
   - Uses Google Gemini API (`gemini-2.5-flash`) with Structured Outputs (`response_mime_type="application/json"`, `response_schema=GeminiExtractionOutput`, `temperature=0.0`).
   - Classifies requirements across 6 dimensions: `Deliverables`, `Features`, `Content Ownership`, `Timeline`, `Constraints`, and `Definition of Done`.
3. **Stage 3 — Deterministic Quote Grounder (`backend/app/grounder.py`)**:
   - Verifies every `confirmed` and `unclear` claim returned by Stage 2 against the raw input text using a two-pass word-bounded, case-insensitive, whitespace/punctuation-normalized substring search.
   - **Hard Rule:** Any claim whose `source_quote` cannot be mathematically located in the input text is stripped, increments `hallucinations_blocked`, and downgrades the corresponding field to `To be confirmed`.
4. **Stage 4 — Symbolic Risk & Contradiction Engine (`backend/app/risk_engine.py`)**:
   - Detects conflicting scope, budget, and timeline cues (e.g., `"simple"` / `"1-page"` paired with `"user login"`, `"admin dashboard"`, or `"Stripe checkout"`), surfaces a Scope Conflict Alert, and auto-injects a High-Priority clarifying question.
   - Computes the weighted **Brief Readiness Index (0–100%)** across all 6 dimensions.

---

## 2. Privacy & Statelessness Disclosures
- **100% Stateless Backend:** No database, object store, or server-side session persistence is used. Input payloads exist strictly in memory for the duration of a single `POST /api/analyze` request.
- **Regex PII Shield Scope & Limitations:** Client-side PII detection uses deterministic regular expressions for common email, phone, honorific, introductory name, and company suffix patterns. Unformatted standalone first names or domain-specific identifiers not matching these patterns may not be masked automatically; users can toggle or review masked tokens in the source strip before submitting.
- **Third-Party API Processing:** When `Protect Client Privacy` is ON, only the masked text is transmitted to the backend and to the Google Gemini API (`gemini-2.5-flash`).

---

## 3. Grounding Telemetry & Accuracy Boundaries
- **`grounding_rate`:** Represents the percentage of *returned* `confirmed` and `unclear` claims whose `source_quote` mathematically resolves to a verified substring in the input text. Because Stage 3 strips all ungrounded claims prior to returning a response, `grounding_rate` is `100%` whenever any claims are returned (and `100%` vacuously when 0 claims are extracted).
- **`hallucinations_blocked`:** Counts the exact number of Stage 2 claims rejected by Stage 3 (missing/fabricated quote or non-factual placeholder value).
- **Symbolic Conflict Detection:** Contradiction detection is rule-based over explicit lexical cues; novel or implicit business contradictions outside the cue catalog still rely on human review of the 3-bucket audit and clarifying questions.
- **Offline Deterministic Fallback (`ALLOW_OFFLINE_FALLBACK`):** By default, the backend requires `GEMINI_API_KEY`. When `ALLOW_OFFLINE_FALLBACK=true` is explicitly configured for offline demos or CI testing, Stage 2 falls back to a zero-hallucination literal pattern extractor (`deterministic_offline_extract`) and reports `mode: "offline_fallback"` in the Judge Mode audit drawer.
