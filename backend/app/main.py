"""FastAPI application for BriefReady Pro (100% stateless, zero database)."""

from __future__ import annotations

import os
from pathlib import Path
import time
from typing import Callable, Literal

from fastapi import FastAPI, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware

from .domain_profiles import BUILTIN_DOMAIN_PROFILES, DomainProfile
from .extractor import (
    GEMINI_MODEL,
    ExtractionConfigError,
    ExtractionTimeoutError,
    ExtractionUpstreamError,
    extract_with_gemini,
)
from .grounder import ground_extraction
from .risk_engine import (
    build_brief_fields,
    build_deliverables_checklist,
    compute_readiness_index,
    detect_contradictions,
)
from .schemas import (
    AnalyzeRequest,
    AnalyzeResponse,
    AuditTelemetry,
    GeminiExtractionOutput,
)
from .versioning import (
    MergeReplyRequest,
    MergeReplyResponse,
    merge_client_reply,
)

ExtractorCallable = Callable[
    [str],
    tuple[
        GeminiExtractionOutput,
        Literal["gemini", "offline_fallback", "empty_input"],
    ],
]


def _load_local_env() -> None:
    """Load backend/.env into process environment without external dependencies."""
    env_path = Path(__file__).resolve().parent.parent / ".env"
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


_load_local_env()


def create_app(extractor_fn: ExtractorCallable | None = None) -> FastAPI:
    """Create and configure the stateless BriefReady Pro FastAPI instance."""
    app = FastAPI(
        title="BriefReady Pro API",
        description="Zero-Hallucination Neuro-Symbolic Project Brief Engine",
        version="1.0.0",
    )

    cors_raw = os.getenv(
        "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
    )
    cors_origins = [origin.strip() for origin in cors_raw.split(",") if origin.strip()]

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["*"],
    )

    app.state.extractor_fn = extractor_fn or extract_with_gemini

    @app.get("/")
    def root() -> dict[str, object]:
        return {
            "service": "BriefReady Pro API",
            "status": "running",
            "stateless": True,
            "frontend_url": "http://127.0.0.1:5173",
            "docs_url": "/docs",
            "health_url": "/api/health",
            "analyze_endpoint": "POST /api/analyze",
        }

    @app.get("/api/health")
    def health() -> dict[str, object]:
        return {
            "status": "ok",
            "stateless": True,
            "model": GEMINI_MODEL,
            "gemini_configured": bool(
                os.getenv("GEMINI_API_KEY", "").strip()
                and os.getenv("GEMINI_API_KEY", "").strip() != "your_gemini_api_key_here"
            ),
        }

    @app.post("/api/analyze", response_model=AnalyzeResponse)
    def analyze_request(payload: AnalyzeRequest) -> AnalyzeResponse:
        start_time = time.perf_counter()
        raw_text = payload.raw_text

        try:
            active_extractor: ExtractorCallable = app.state.extractor_fn
            extraction, mode = active_extractor(raw_text)
        except ExtractionConfigError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except ExtractionTimeoutError as exc:
            raise HTTPException(status_code=504, detail=str(exc)) from exc
        except ExtractionUpstreamError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc

        # Stage 3: Deterministic Quote Grounder
        grounding = ground_extraction(raw_text, extraction)

        # Stage 4: Symbolic Risk & Contradiction Engine
        contradictions, updated_questions = detect_contradictions(
            raw_text, grounding.questions
        )
        brief_fields = build_brief_fields(grounding)
        deliverables_checklist = build_deliverables_checklist(grounding)
        readiness_index = compute_readiness_index(grounding)

        latency_ms = round((time.perf_counter() - start_time) * 1000.0, 2)

        telemetry = AuditTelemetry(
            quotes_verified=grounding.quotes_verified,
            hallucinations_blocked=grounding.hallucinations_blocked,
            grounding_rate=grounding.grounding_rate,
            latency_ms=latency_ms,
        )

        return AnalyzeResponse(
            raw_text=raw_text,
            confirmed=grounding.confirmed,
            unclear=grounding.unclear,
            missing=grounding.missing,
            questions=updated_questions,
            contradictions=contradictions,
            brief_fields=brief_fields,
            deliverables_checklist=deliverables_checklist,
            readiness_index=readiness_index,
            telemetry=telemetry,
            mode=mode,
        )

    @app.get("/api/profiles", response_model=list[DomainProfile])
    def list_domain_profiles() -> list[DomainProfile]:
        """Return built-in B2B domain profiles and readiness gates."""
        return list(BUILTIN_DOMAIN_PROFILES.values())

    @app.post("/api/analyze/merge", response_model=MergeReplyResponse)
    def merge_reply_endpoint(
        payload: MergeReplyRequest, response: Response
    ) -> MergeReplyResponse:
        """
        Phase 1 multi-turn clarification merge endpoint.

        Explicitly honors retention_mode: 'ephemeral' guarantees zero server-side
        persistence and attaches X-BriefReady-Retention: ephemeral.
        """
        start_time = time.perf_counter()
        active_extractor: ExtractorCallable = app.state.extractor_fn

        try:
            result = merge_client_reply(
                request=payload,
                extractor_fn=active_extractor,
                latency_ms=0.0,
            )
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except ExtractionConfigError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except ExtractionTimeoutError as exc:
            raise HTTPException(status_code=504, detail=str(exc)) from exc
        except ExtractionUpstreamError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc

        elapsed_ms = round((time.perf_counter() - start_time) * 1000.0, 2)
        result.merged_brief.telemetry.latency_ms = elapsed_ms
        response.headers["X-BriefReady-Retention"] = payload.retention_mode
        return result

    return app


app = create_app()
