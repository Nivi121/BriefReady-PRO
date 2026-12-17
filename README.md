# BriefReady Pro

**Zero-Hallucination Project Brief Engine** — converts messy, unstructured client project requests into a verified **Confirmed / Unclear / Missing** audit, an inline-editable brief forced strictly to **`To be confirmed`** for all unstated details, and channel-ready clarifying questions.

> **Golden Rule (Zero Silent Assumptions):** Never invent, infer, or guess missing project details. Any requirement not explicitly grounded in the client's pasted message resolves to `"To be confirmed"`.

---

## Architecture (4-Stage Neuro-Symbolic Pipeline)
1. **Stage 1 — Client-Side PII Shield (`/frontend/src/utils/piiShield.ts`):** Local regex masking (`[EMAIL_1]`, `[PHONE_1]`, `[PERSON_1]`, `[ORG_1]`) toggled via `Protect Client Privacy: ON/OFF`, with exact offset re-hydration so quote highlights never drift.
2. **Stage 2 — Strict Schema Extraction (`/backend/app/extractor.py`):** Calls Google Gemini (`gemini-2.5-flash`) with Structured Outputs (`response_mime_type="application/json"`, Pydantic v2 `GeminiExtractionOutput`, `temperature=0.0`) across 6 dimensions (`Deliverables`, `Features`, `Content Ownership`, `Timeline`, `Constraints`, `Definition of Done`).
3. **Stage 3 — Deterministic Quote Grounder (`/backend/app/grounder.py`):** Two-pass case-insensitive, whitespace/punctuation-normalized substring search computing exact `start_idx`/`end_idx`. Strips any ungrounded claim, increments `hallucinations_blocked`, and downgrades unverified fields to `"To be confirmed"`.
4. **Stage 4 — Symbolic Risk & Contradiction Engine (`/backend/app/risk_engine.py`):** Detects conflicting scope/budget/timeline cues, auto-injects High-priority clarifying questions, and computes the synced weighted **Brief Readiness Index (0–100%)**.

---

## Repository Structure
```text
BriefReady-PRO/
├── api/                # Vercel Python serverless entrypoint (api/index.py)
├── backend/            # Python + FastAPI + Pydantic v2 + google-genai (100% stateless)
│   ├── app/
│   │   ├── main.py
│   │   ├── schemas.py
│   │   ├── extractor.py
│   │   ├── grounder.py
│   │   └── risk_engine.py
│   ├── .env.example
│   └── requirements.txt
├── frontend/           # React 18 + TypeScript + Tailwind CSS (Vite)
│   ├── src/
│   └── public/
├── tests/
│   └── eval_suite.py   # 15-case adversarial Pytest benchmark
├── docs/
│   ├── DISCLOSURES.md
│   └── BriefReady_Pro_Project_Report.pdf
├── vercel.json
└── requirements.txt
```

---

## Clone & Run Locally

### Prerequisites
- **Python 3.11+**
- **Node.js 18+** & `npm`
- A **Google Gemini API Key** (optional: enable `ALLOW_OFFLINE_FALLBACK=true` for zero-hallucination deterministic offline mode)

### 1. Clone the Repository
```bash
git clone https://github.com/Nivi121/BriefReady-PRO.git
cd BriefReady-PRO
```

### 2. Backend Setup (FastAPI)
```bash
# Configure environment (Windows: copy backend\.env.example backend\.env)
cp backend/.env.example backend/.env
# Edit backend/.env to set GEMINI_API_KEY=... (or set ALLOW_OFFLINE_FALLBACK=true for offline demo mode)

# Install dependencies and start server from repository root
pip install -r backend/requirements.txt
uvicorn backend.app.main:app --reload --port 8000
```
Health check: `http://127.0.0.1:8000/api/health`

### 3. Frontend Setup (Vite + React)
In a second terminal:
```powershell
cd frontend
npm install
npm run dev
```
Open **`http://127.0.0.1:5173`** in your browser.

### 4. Production Build Verification
```powershell
cd frontend
npm run build   # runs tsc -b && vite build
```

### 5. Run the Adversarial Eval & Phase 1 Commercial Suites
```bash
pytest tests/eval_suite.py -v
pytest tests/test_commercial_phase1.py -v
```
`tests/eval_suite.py` asserts `15/15 passed`, `grounding_rate == 100%`, `hallucination_leakage == 0%`, contradiction detection, and `< 2.5s` latency. `tests/test_commercial_phase1.py` verifies `4/4` domain-profile weight gates and multi-turn `v1 -> v2` reply merging.

---

## Disclosures
See [docs/DISCLOSURES.md](docs/DISCLOSURES.md) for privacy, statelessness, fallback modes, and PII regex coverage details.
