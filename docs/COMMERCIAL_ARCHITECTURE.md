# BriefReady Pro — Commercial B2B Architecture & Rollout Specification

> **Core Product DNA (Non-Negotiable):** Zero Silent Assumptions. Every confirmed claim must link mathematically (`start_idx`, `end_idx`) to a verified source quote; every unconfirmed requirement remains explicitly marked `"To be confirmed"` until resolved by client input or authorized workspace sign-off.

---

## 1. Target Buyers & v1.0 Commercial Product Spec

### 1.1 Ideal Customer Profile (ICP) & Personas
| Persona | Primary Pain Point | Core BriefReady Pro Workflow | Acceptance Criteria |
| :--- | :--- | :--- | :--- |
| **Agency Account Lead / Sales Engineer** | Informal WhatsApp/email leads quoted too early cause margin-eroding scope creep. | Ingests raw lead → sends 1-click prioritized questions → merges client replies (`v1 → v2`) until `"Ready for Estimate"` gate passes. | Readiness Index ≥ profile threshold; zero `"To be confirmed"` blockers in required dimensions; auditable `VersionDiff`. |
| **Technical Solutions Architect** | Hidden complexity (`"simple 1-page site"` + `"Stripe + multi-vendor"`) missed during discovery. | Reviews **Scope Conflict Alert**, inspects exact citation offsets, sets Domain Profile weights (`Web App`, `Mobile App`, `Data/AI`). | High-severity contradictions block `"Ready for Estimate"` status until resolved and logged. |
| **Delivery Manager / PM** | Ambiguity at kickoff around copy/media ownership and Definition of Done. | Exports approved brief (`vN -> Approved`) into SOW draft, Markdown, PDF/DOCX, or Jira/Linear/Notion tasks. | 100% of deliverables trace to grounded quotes or explicit signed-off assumptions/exclusions. |
| **Enterprise Security / Legal Reviewer** | Strict client NDAs prohibit storing raw client transcripts or leaking codenames/secrets to LLMs. | Enables **Zero-Retention Ephemeral Mode** + custom redaction rules + inspects **Pre-Send Payload Preview** before API dispatch. | Zero DB writes in Ephemeral Mode (`X-BriefReady-Retention: ephemeral`); immutable RBAC audit trail in Workspace Mode. |

### 1.2 Lifecycle State Machine (`v1 -> v2 -> Approved`)
1. **`Draft` (`v1`)**: Initial unstructured request analyzed; unstated dimensions forced to `"To be confirmed"`.
2. **`In Clarification` (`v1..vN`)**: Client replies merged via `/api/analyze/merge`; only grounded claims in replies resolve `"To be confirmed"` fields.
3. **`Ready for Estimate`**: `readiness_index >= profile.ready_for_estimate_threshold`, all `profile.required_dimensions` resolved, and zero unresolved `High` contradictions.
4. **`Approved`**: Locked immutable snapshot signed off by an `Editor`/`Approver` workspace role, unlocking SOW/PDF/DOCX/PM handoffs.

---

## 2. Updated Commercial System Architecture

```mermaid
flowchart LR
    U["Client Input: Chat / Email / Transcript / PDF / DOCX"] --> R["Stage 1: Client-Side Redaction + Pre-Send Payload Preview"]
    R -->|"Zero-Retention NDA Mode"| EP["Stateless API Pipeline (In-Memory Only)"]
    R -->|"Opt-In Workspace Mode (TLS + KMS)"| GW["Auth / RBAC / Rate-Limit Gateway"]
    GW --> EP
    EP --> ING["Multi-Format Parser + Segment Attribution"]
    ING --> EXT["Stage 2: Model Router (Gemini 2.5 Flash + Retry/Fallback)"]
    EXT --> GRD["Stage 3: Deterministic Two-Pass Quote Grounder"]
    GRD --> RSK["Stage 4: Contradiction Engine + Domain Profile Readiness + Version Diff"]
    RSK -->|"Mode == Ephemeral"| RESP["Response + X-BriefReady-Retention: ephemeral (0 DB writes)"]
    RSK -->|"Mode == Persisted"| DB[("Encrypted Postgres: Briefs, Versions, Audit Log")]
    DB --> EXP["Handoffs: SOW / PDF / DOCX / Slack / Jira / Linear / Notion"]
```

### 2.1 Ephemeral vs. Persisted Workspace Isolation (Hard Boundary)
| Capability | Ephemeral (Zero-Retention NDA) Mode | Opt-In Encrypted Workspace Mode |
| :--- | :--- | :--- |
| **Database Persistence** | **None.** Zero rows written to Postgres, Redis, logs, or object storage. | Envelope-encrypted (`AES-256-GCM` per-workspace DEK via KMS) Postgres storage. |
| **Multi-Turn Merge (`v1 → v2`)** | Client passes `previous_brief` JSON in memory (`POST /api/analyze/merge`); server merges and discards immediately. | Server loads `brief_versions[vN]` by `brief_id`, writes `vN+1`, and emits `audit_events`. |
| **Audit Logging** | Returns telemetry (`quotes_verified`, `hallucinations_blocked`, `grounding_rate`) transiently in response only. | Appends immutable hash-chained `audit_events` (`who`, `action`, `version`, `timestamp`) with zero raw PII if client shield was active. |
| **Response Header** | `X-BriefReady-Retention: ephemeral` | `X-BriefReady-Retention: persisted_workspace` |

---

## 3. Database & API Schema Design

### 3.1 PostgreSQL DDL (Persisted Workspace Mode Only)
```sql
CREATE TABLE workspaces (
    id UUID PRIMARY KEY,
    name TEXT NOT NULL,
    default_retention_mode TEXT NOT NULL CHECK (default_retention_mode IN ('ephemeral', 'persisted_workspace')),
    kms_key_id TEXT NOT NULL,
    token_budget_monthly BIGINT NOT NULL DEFAULT 2000000,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE workspace_members (
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id UUID NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'editor', 'approver', 'viewer')),
    PRIMARY KEY (workspace_id, user_id)
);

CREATE TABLE domain_profiles (
    id TEXT NOT NULL,
    workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    weights_json JSONB NOT NULL, -- must sum to 100 across 6 dimensions
    ready_threshold INT NOT NULL CHECK (ready_threshold BETWEEN 50 AND 100),
    required_dimensions JSONB NOT NULL,
    PRIMARY KEY (workspace_id, id)
);

CREATE TABLE briefs (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    domain_profile_id TEXT NOT NULL,
    current_version INT NOT NULL DEFAULT 1,
    lifecycle_status TEXT NOT NULL CHECK (lifecycle_status IN ('Draft', 'In Clarification', 'Ready for Estimate', 'Approved')),
    created_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE brief_versions (
    id UUID PRIMARY KEY,
    brief_id UUID NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
    version_number INT NOT NULL,
    brief_payload_enc BYTEA NOT NULL, -- encrypted AnalyzeResponse + diff snapshot
    readiness_index INT NOT NULL CHECK (readiness_index BETWEEN 0 AND 100),
    hallucinations_blocked INT NOT NULL DEFAULT 0,
    grounding_rate NUMERIC(5,2) NOT NULL DEFAULT 100.00,
    created_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (brief_id, version_number)
);

CREATE TABLE source_snippets (
    id UUID PRIMARY KEY,
    brief_version_id UUID NOT NULL REFERENCES brief_versions(id) ON DELETE CASCADE,
    source_type TEXT NOT NULL CHECK (source_type IN ('paste', 'whatsapp_export', 'email_thread', 'transcript', 'txt', 'md', 'pdf', 'docx')),
    source_label TEXT NOT NULL,
    redacted_text_enc BYTEA NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE clarification_threads (
    id UUID PRIMARY KEY,
    brief_id UUID NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
    from_version INT NOT NULL,
    to_version INT NOT NULL,
    questions_json JSONB NOT NULL,
    diff_json JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_events (
    id BIGSERIAL PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    brief_id UUID REFERENCES briefs(id) ON DELETE SET NULL,
    actor_user_id UUID NOT NULL,
    event_type TEXT NOT NULL CHECK (event_type IN ('analyze', 'merge_reply', 'inline_edit', 'approve', 'export_sow', 'export_pdf', 'profile_update')),
    metadata_json JSONB NOT NULL,
    prev_event_hash TEXT NOT NULL,
    event_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 3.2 Commercial API Endpoints
- `POST /api/analyze` — Initial stateless analysis (`v1` extraction + grounding + contradictions + readiness).
- `GET /api/profiles` — List built-in and workspace domain profiles (`web_app`, `mobile_app`, `ui_ux`, `data_ai`, `custom`).
- `POST /api/analyze/merge` — Multi-turn clarification reply merge (`vN -> vN+1`), returning `VersionDiff`, `ready_for_estimate`, `blocking_dimensions`, and honoring `retention_mode`.
- `POST /api/workspaces/{ws_id}/briefs/{brief_id}/ingest-file` *(Phase 2)* — Parse `.txt`/`.md`/`.pdf`/`.docx` into attributable `source_snippets`.
- `POST /api/workspaces/{ws_id}/briefs/{brief_id}/approve` *(Phase 2)* — Role-gated (`approver`/`owner`) immutable version lock + audit log event.
- `POST /api/workspaces/{ws_id}/briefs/{brief_id}/export` *(Phase 2/3)* — Generate Markdown, SOW draft, PDF, DOCX, or push tasks to Slack/Notion/Jira/Linear.

---

## 4. Phased Implementation Plan & Starter Modules

### Phase 1 — Multi-Turn Scoping & Domain Profiles (Implemented Starter Modules)
- **Domain Profiles & Readiness Gates (`backend/app/domain_profiles.py`):** Built-in profiles (`web_app`, `mobile_app`, `ui_ux`, `data_ai`) + validated custom profiles (`sum(weights) == 100`) and `evaluate_readiness_with_profile`.
- **Multi-Turn Merger & Version Diff (`backend/app/versioning.py`):** `merge_client_reply` and `compute_version_diff` strictly ground new client replies through Stage 2 + Stage 3 before resolving `"To be confirmed"` fields, preserving audit trails and blocking ungrounded reply hallucinations.
- **API Integration (`backend/app/main.py`):** Exposes `GET /api/profiles` and `POST /api/analyze/merge` with `X-BriefReady-Retention`.
- **Enterprise Redaction & Pre-Send Preview (`frontend/src/utils/enhancedRedaction.ts`):** Composes `applyPiiShield` with custom codenames, internal URLs, API secrets, and pricing redaction plus `PreSendPayloadPreview`.

### Phase 2 — Workspaces, Multi-Format Ingestion & Formal Handoffs
- **Document Parsers (`backend/app/ingestion.py`):** Deterministic text extractors (`pypdf` for PDF, `python-docx` for DOCX, WhatsApp/Slack timestamp parsers) outputting `(snippet_id, page_or_line, text)` so quote grounder offsets trace back to page/message coordinates.
- **Encrypted Persistence & RBAC (`backend/app/storage/`):** SQLAlchemy async repository + KMS envelope encryption + OIDC/JWT middleware (`owner`, `admin`, `editor`, `approver`, `viewer`), bypassed cleanly when `retention_mode == "ephemeral"`.
- **SOW / PDF / DOCX Exporter (`backend/app/exports.py`):** Generates client-ready Scope & SOW packets highlighting `"Confirmed"`, `"Explicit Exclusions"`, and `"To be confirmed"` sections.

### Phase 3 — Enterprise Reliability, Observability & Integrations
- **Model Routing & Backoff (`backend/app/llm_router.py`):** Exponential backoff on HTTP 429/503, circuit breaker to `offline_fallback` or secondary model, and per-workspace token/cost ledger.
- **Observability & Connectors:** OpenTelemetry spans (`stage1..stage4` latency, `grounding_rate`, `hallucinations_blocked`), structured error codes (`ERR_TIMEOUT`, `ERR_RATE_LIMIT`, `ERR_MALFORMED_FILE`, `ERR_PAYLOAD_TOO_LARGE`), and webhook/OAuth connectors for Slack, Notion, Jira, Linear, and HubSpot/Salesforce.

---

## 5. Testing, Error Contract & Governance Strategy

### 5.1 Structured Error Contract
| HTTP Status | Error Code | Recovery UX |
| :--- | :--- | :--- |
| `413` / `422` | `ERR_INPUT_LIMIT` / `ERR_INVALID_PROFILE` | Inline validation guidance; preserves user draft without clearing input. |
| `429` | `ERR_RATE_LIMITED` | Displays retry countdown (`Retry-After`) and offers local zero-hallucination fallback mode. |
| `502` / `504` | `ERR_UPSTREAM_FAILURE` / `ERR_LLM_TIMEOUT` | Automatic bounded retry; if exhausted, offers safe offline fallback without losing typed text. |

### 5.2 Expanded CI/CD Adversarial Regression Matrix
- **Core Zero-Hallucination Gate (`tests/eval_suite.py`):** 15 baseline adversarial cases (`grounding_rate == 100%`, `0%` leakage, `< 2.5s` latency).
- **Phase 1 Commercial Gate (`tests/test_commercial_phase1.py`):** Domain profile weight sum enforcement (`== 100`), `v1 -> v2` multi-turn merge diff accuracy, reply-hallucination blocking, and `X-BriefReady-Retention` isolation.
- **Phase 2/3 Regression Packs (CI targets):** Multi-speaker meeting transcripts with conflicting stakeholders, shifting mid-thread budgets (`$10k -> $6k`), malformed/password-protected PDFs, and RBAC permission boundary tests.
