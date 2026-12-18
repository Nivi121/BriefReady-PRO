"""Commercial Phase 1 tests: domain profiles, multi-turn versioning, and retention modes."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Literal

import pytest
from fastapi.testclient import TestClient

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend.app.domain_profiles import (  # noqa: E402
    BUILTIN_DOMAIN_PROFILES,
    DomainProfile,
    evaluate_readiness_with_profile,
)
from backend.app.extractor import (  # noqa: E402
    build_empty_extraction,
    deterministic_offline_extract,
)
from backend.app.main import create_app  # noqa: E402
from backend.app.schemas import (  # noqa: E402
    UNRESOLVED_SENTINEL,
    AnalyzeResponse,
    ClarifyingQuestion,
    GeminiExtractionOutput,
    RawConfirmedItem,
)
from backend.app.versioning import MergeReplyResponse  # noqa: E402


def _offline_extractor(
    raw_text: str,
) -> tuple[GeminiExtractionOutput, Literal["gemini", "offline_fallback", "empty_input"]]:
    if not raw_text.strip():
        return build_empty_extraction(), "empty_input"
    return deterministic_offline_extract(raw_text), "offline_fallback"


def test_domain_profile_weight_validation() -> None:
    with pytest.raises(ValueError, match="sum to exactly 100"):
        DomainProfile(
            id="bad_profile",
            name="Bad",
            description="Invalid weights",
            weights={
                "Deliverables": 50,
                "Features": 20,
                "Timeline": 15,
                "Constraints": 15,
                "Content Ownership": 15,
                "Definition of Done": 10,
            },
        )

    mobile = BUILTIN_DOMAIN_PROFILES["mobile_app"]
    eval_res = evaluate_readiness_with_profile(
        confirmed_categories=["Deliverables", "Features", "Constraints", "Timeline"],
        unclear_categories=[],
        profile=mobile,
    )
    assert eval_res.readiness_index == 75
    assert eval_res.ready_for_estimate is False  # threshold is 80 for mobile_app


def test_multiturn_reply_merge_and_version_diff() -> None:
    app = create_app(extractor_fn=_offline_extractor)
    client = TestClient(app)

    # Turn 1 (v1): Vague initial client request
    v1_resp = client.post(
        "/api/analyze", json={"raw_text": "Build a modern website quickly"}
    )
    assert v1_resp.status_code == 200
    v1_brief = AnalyzeResponse.model_validate(v1_resp.json())
    assert v1_brief.brief_fields["Features"].value == UNRESOLVED_SENTINEL

    # Turn 2 (v2): Client answers clarifying questions
    merge_resp = client.post(
        "/api/analyze/merge",
        json={
            "previous_brief": v1_brief.model_dump(),
            "previous_version": 1,
            "client_reply": "We need user login and a contact form, budget is $3,500.",
            "domain_profile_id": "web_app",
            "retention_mode": "ephemeral",
            "source_label": "WhatsApp Reply #1",
        },
    )
    assert merge_resp.status_code == 200
    assert merge_resp.headers["X-BriefReady-Retention"] == "ephemeral"

    v2 = MergeReplyResponse.model_validate(merge_resp.json())
    assert v2.version == 2
    assert v2.diff.from_version == 1
    assert v2.diff.to_version == 2
    assert v2.diff.resolved_count == 2  # Features + Constraints resolved!
    assert v2.diff.readiness_delta > 0
    assert v2.merged_brief.brief_fields["Features"].status == "Confirmed"
    assert v2.merged_brief.brief_fields["Constraints"].status == "Confirmed"
    # Still unstated dimensions remain strictly "To be confirmed"
    assert v2.merged_brief.brief_fields["Timeline"].value == UNRESOLVED_SENTINEL
    assert v2.merged_brief.telemetry.grounding_rate == 100.0


def test_multiturn_merge_blocks_hallucinated_reply_claims() -> None:
    def hallucinating_reply_extractor(raw_text: str):
        return (
            GeminiExtractionOutput(
                confirmed=[
                    RawConfirmedItem(
                        id="c-hallucinated",
                        category="Timeline",
                        label="Launch Date",
                        value="Next Monday",
                        source_quote="launch next Monday guaranteed",  # NOT IN REPLY
                    )
                ],
                unclear=[],
                missing=[],
                questions=[
                    ClarifyingQuestion(
                        id="q-fake",
                        priority="High",
                        question="Ready for Monday?",
                        linked_item_id="c-hallucinated",
                    )
                ],
            ),
            "gemini",
        )

    base_client = TestClient(create_app(extractor_fn=_offline_extractor))
    v1_brief = AnalyzeResponse.model_validate(
        base_client.post("/api/analyze", json={"raw_text": "Build a website"}).json()
    )

    merge_client = TestClient(create_app(extractor_fn=hallucinating_reply_extractor))
    merge_resp = merge_client.post(
        "/api/analyze/merge",
        json={
            "previous_brief": v1_brief.model_dump(),
            "previous_version": 1,
            "client_reply": "Sounds good, let me check with my team.",
            "retention_mode": "persisted_workspace",
        },
    )
    assert merge_resp.status_code == 200
    v2 = MergeReplyResponse.model_validate(merge_resp.json())
    assert v2.merged_brief.telemetry.hallucinations_blocked == 1
    assert v2.merged_brief.brief_fields["Timeline"].value == UNRESOLVED_SENTINEL
    assert v2.diff.resolved_count == 0


def test_list_domain_profiles_endpoint() -> None:
    client = TestClient(create_app(extractor_fn=_offline_extractor))
    resp = client.get("/api/profiles")
    assert resp.status_code == 200
    profiles = resp.json()
    ids = {p["id"] for p in profiles}
    assert {"web_app", "mobile_app", "ui_ux", "data_ai"}.issubset(ids)


def test_negated_complexity_and_multicurrency_budget() -> None:
    client = TestClient(create_app(extractor_fn=_offline_extractor))

    negated = client.post(
        "/api/analyze",
        json={
            "raw_text": "Build a simple 1-page site. No user login and without admin dashboard or Stripe checkout."
        },
    ).json()
    assert negated["contradictions"] == []
    assert not any(c["category"] == "Features" for c in negated["confirmed"])

    euro = client.post(
        "/api/analyze",
        json={"raw_text": "Need a portfolio site with €2,500 budget."},
    ).json()
    assert euro["brief_fields"]["Constraints"]["status"] == "Confirmed"
    assert "€2,500" in euro["brief_fields"]["Constraints"]["value"]


def test_v2_merge_drops_stale_questions_and_resolved_timeline_conflict() -> None:
    client = TestClient(create_app(extractor_fn=_offline_extractor))
    v1 = client.post(
        "/api/analyze", json={"raw_text": "Build a modern website quickly"}
    ).json()
    v2 = client.post(
        "/api/analyze/merge",
        json={
            "previous_brief": v1,
            "previous_version": 1,
            "client_reply": (
                "We need user login and a contact form, budget is $3,500, "
                "we will provide all copy and images, launch on May 15, 2027, and pass mobile QA."
            ),
            "domain_profile_id": "web_app",
            "retention_mode": "ephemeral",
        },
    ).json()
    assert v2["ready_for_estimate"] is True
    assert v2["status"] == "Ready for Estimate"
    assert v2["merged_brief"]["contradictions"] == []
    assert not any(
        "Deliverables" in q["question"] for q in v2["merged_brief"]["questions"]
    )
