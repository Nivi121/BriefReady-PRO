"""Pydantic v2 schemas and canonical constants for BriefReady Pro."""

from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field, field_validator

DimensionCategory = Literal[
    "Deliverables",
    "Features",
    "Content Ownership",
    "Timeline",
    "Constraints",
    "Definition of Done",
]

DIMENSIONS: tuple[DimensionCategory, ...] = (
    "Deliverables",
    "Features",
    "Content Ownership",
    "Timeline",
    "Constraints",
    "Definition of Done",
)

DIMENSION_WEIGHTS: dict[DimensionCategory, int] = {
    "Deliverables": 25,
    "Features": 20,
    "Timeline": 15,
    "Constraints": 15,
    "Content Ownership": 15,
    "Definition of Done": 10,
}

UNRESOLVED_SENTINEL = "To be confirmed"
MAX_INPUT_CHARS = 50_000


class RawConfirmedItem(BaseModel):
    """Unverified confirmed claim produced by Stage 2 extraction."""

    id: str = Field(..., min_length=1)
    category: DimensionCategory
    label: str = Field(..., min_length=1)
    value: str = Field(..., min_length=1)
    source_quote: str = Field(..., min_length=1)


class RawUnclearItem(BaseModel):
    """Unverified ambiguous/subjective claim produced by Stage 2 extraction."""

    id: str = Field(..., min_length=1)
    category: DimensionCategory
    term: str = Field(..., min_length=1)
    reason: str = Field(..., min_length=1)
    source_quote: str = Field(..., min_length=1)


class MissingItem(BaseModel):
    """Missing requirement dimension identified during extraction or grounding."""

    id: str = Field(..., min_length=1)
    category: DimensionCategory
    label: str = Field(..., min_length=1)
    impact: str = Field(..., min_length=1)


class ClarifyingQuestion(BaseModel):
    """Prioritized clarification question for the client."""

    id: str = Field(..., min_length=1)
    priority: Literal["High", "Medium", "Low"]
    question: str = Field(..., min_length=1)
    linked_item_id: str = Field(..., min_length=1)


class GeminiExtractionOutput(BaseModel):
    """Strict structured output schema enforced on Gemini 2.5 Flash."""

    confirmed: list[RawConfirmedItem] = Field(default_factory=list)
    unclear: list[RawUnclearItem] = Field(default_factory=list)
    missing: list[MissingItem] = Field(default_factory=list)
    questions: list[ClarifyingQuestion] = Field(default_factory=list)


class GroundedConfirmedItem(RawConfirmedItem):
    """Confirmed claim mathematically verified against the raw input text."""

    start_idx: int = Field(..., ge=0)
    end_idx: int = Field(..., gt=0)
    verified: bool = True


class GroundedUnclearItem(RawUnclearItem):
    """Unclear/ambiguous claim mathematically verified against the raw input text."""

    start_idx: int = Field(..., ge=0)
    end_idx: int = Field(..., gt=0)
    verified: bool = True


class ContradictionItem(BaseModel):
    """Conflicting scope/timeline/budget cues detected by Stage 4 symbolic rules."""

    id: str
    title: str
    severity: Literal["High", "Medium"]
    reason: str
    quote_a: str
    start_idx_a: int = Field(..., ge=0)
    end_idx_a: int = Field(..., gt=0)
    quote_b: str
    start_idx_b: int = Field(..., ge=0)
    end_idx_b: int = Field(..., gt=0)
    question_id: str


class BriefField(BaseModel):
    """Editable brief field strictly grounded in confirmed items or 'To be confirmed'."""

    category: DimensionCategory
    status: Literal["Confirmed", "To be confirmed"]
    value: str
    confirmed_item_ids: list[str] = Field(default_factory=list)


class ChecklistItem(BaseModel):
    """Deliverables checklist item derived strictly from confirmed deliverables."""

    id: str
    label: str
    value: str
    confirmed: bool
    source_quote: str | None = None
    linked_item_id: str | None = None


class AuditTelemetry(BaseModel):
    """Verification audit metrics for Judge Mode drawer."""

    quotes_verified: int = Field(..., ge=0)
    hallucinations_blocked: int = Field(..., ge=0)
    grounding_rate: float = Field(..., ge=0.0, le=100.0)
    latency_ms: float = Field(..., ge=0.0)


class AnalyzeRequest(BaseModel):
    """Stateless input payload for POST /api/analyze."""

    raw_text: str = Field(..., description="Client project request text (may contain PII shield tokens).")

    @field_validator("raw_text")
    @classmethod
    def check_max_length(cls, v: str) -> str:
        if len(v) > MAX_INPUT_CHARS:
            raise ValueError(
                f"Input exceeds maximum supported length of {MAX_INPUT_CHARS:,} characters."
            )
        return v


class AnalyzeResponse(BaseModel):
    """Full 4-stage neuro-symbolic analysis output."""

    raw_text: str
    confirmed: list[GroundedConfirmedItem]
    unclear: list[GroundedUnclearItem]
    missing: list[MissingItem]
    questions: list[ClarifyingQuestion]
    contradictions: list[ContradictionItem]
    brief_fields: dict[DimensionCategory, BriefField]
    deliverables_checklist: list[ChecklistItem]
    readiness_index: int = Field(..., ge=0, le=100)
    telemetry: AuditTelemetry
    mode: Literal["gemini", "offline_fallback", "empty_input"] = "gemini"
