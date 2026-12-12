# BriefReady Pro

**Zero-Hallucination Project Brief Engine** — converts messy, unstructured client project requests into a verified **Confirmed / Unclear / Missing** audit, an inline-editable brief forced to **`To be confirmed`** for all unstated details, and channel-ready clarifying questions.

## Repository Layout
- `/backend` — Python + FastAPI + Pydantic v2 + Google Gemini API (`google-genai` SDK, `gemini-2.5-flash`), 100% stateless
- `/frontend` — React + TypeScript + Tailwind CSS (Vite, deployable on Vercel)
- `/tests` — Pytest + `eval_suite.py` (15-case adversarial benchmark)
- `/docs` — `DISCLOSURES.md` and architecture notes

## Local Development

### 1. Backend
```powershell
cd backend
copy .env.example .env
# Add your GEMINI_API_KEY to backend/.env (or set ALLOW_OFFLINE_FALLBACK=true for offline demo mode)
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

### 2. Frontend
```powershell
cd frontend
npm install
npm run dev
```

### 3. Adversarial Benchmark Suite
```powershell
pytest tests/eval_suite.py -v
```
