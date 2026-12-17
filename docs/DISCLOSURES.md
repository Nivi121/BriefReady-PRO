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
   - **Hard Rule:** Any claim whose `source_quote` cannot be mathematically located in the input text is stripped, increments `hallucinations_blocked`, downgrades the corresponding field to `To be confirmed`, and sanitizes linked questions.
4. **Stage 4 — Symbolic Risk & Contradiction Engine (`backend/app/risk_engine.py`)**:
   - Detects conflicting scope, budget, and timeline cues (e.g., `"simple"` / `"1-page"` / `"low-budget"` / `"quick"` paired with `"user login"`, `"admin dashboard"`, `"Stripe checkout"`, `"real-time chat"`, `"AI chatbot"`, or `"role-based"`), surfaces a Scope Conflict Alert, and auto-injects High-Priority clarifying questions.
   - Computes the weighted **Brief Readiness Index (0–100%)** across all 6 dimensions (`Deliverables` 25%, `Features` 20%, `Timeline` 15%, `Constraints` 15%, `Content Ownership` 15%, `Definition of Done` 10%).

---

## 2. Privacy & Statelessness Disclosures
- **100% Stateless Backend (Zero Database):** No database, object store, or server-side session persistence is used. Input payloads exist strictly in memory for the duration of a single `POST /api/analyze` request. Refreshing the page resets client state cleanly with zero residual server data.
- **Regex PII Shield Scope & Limitations:** Client-side PII detection uses deterministic regular expressions for common email, phone, honorific, introductory name (`I'm ...`, `my name is ...`), and company suffix (`Inc.`, `LLC`, `Ltd.`, `Labs`, etc.) patterns. Standalone unformatted first names, nicknames, or domain-specific identifiers not matching these patterns are not masked automatically; users can inspect masked tokens in the source bar before clicking Analyze.
- **Third-Party API Processing:** When `Protect Client Privacy` is ON, only the masked text is transmitted to the backend and to the Google Gemini API (`gemini-2.5-flash`).

---

## 3. Grounding Telemetry & Accuracy Boundaries
- **`grounding_rate`:** Represents the percentage of *returned* `confirmed` and `unclear` claims whose `source_quote` mathematically resolves to a verified substring in the input text. Because Stage 3 strips all ungrounded claims prior to returning a response, `grounding_rate` is `100%` whenever any claims are returned (and `100%` vacuously when 0 claims are extracted).
- **`hallucinations_blocked`:** Counts the exact number of Stage 2 claims rejected by Stage 3 (missing/fabricated quote or non-factual placeholder value).
- **Symbolic Conflict Detection:** Contradiction detection is rule-based over explicit lexical cues; novel or implicit business contradictions outside the cue catalog still rely on human review of the 3-bucket audit and clarifying questions.
- **Execution Modes (`gemini_live`, `offline_fallback`, `static_client_fallback`):**
  - **`gemini_live`:** Default production mode when `GEMINI_API_KEY` is configured on the backend.
  - **`offline_fallback`:** Enabled only when `GEMINI_API_KEY` is unset and `ALLOW_OFFLINE_FALLBACK=true` is explicitly configured (e.g. local offline demos or CI). Stage 2 uses a zero-hallucination literal pattern extractor (`deterministic_offline_extract`) and reports this clearly in the **Judge Mode · Verification Audit** panel.
  - **`static_client_fallback`:** Browser-only zero-hallucination fallback (`frontend/src/utils/clientFallback.ts`) triggered only when the frontend is deployed as static drag-and-drop files without a reachable `/api/analyze` backend; also disclosed transparently in Judge Mode.

## 4. Known Scope Boundaries & Operational Limits
- **Multi-Turn Merge & Domain Profiles:** Supported cleanly in stateless ephemeral mode (`POST /api/analyze/merge`, `GET /api/profiles`, and client-side `mergeStaticClientFallback`). Server-side workspace persistence, user accounts/RBAC, `.pdf`/`.docx` uploads, and CRM/PM integrations (Slack, Jira, Linear, Notion) are architectural Phase 2–3 extensions documented in `docs/COMMERCIAL_ARCHITECTURE.md` and intentionally omitted from the zero-integration v1 UI so no stubbed/incomplete controls appear.
- **Static Drag-and-Drop Deployment:** When deployed as pure static files (`frontend/dist`) without a live FastAPI backend, `App.tsx` automatically routes `/api/analyze` and `/api/analyze/merge` through the browser-side zero-hallucination fallback (`static_client_fallback`), disclosed transparently in the **Judge Mode · Verification Audit** panel.
