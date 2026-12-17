"""Configurable B2B domain profiles and readiness threshold gates."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable

from pydantic import BaseModel, Field, model_validator

from .schemas import DIMENSION_WEIGHTS, DIMENSIONS, DimensionCategory


class DomainProfile(BaseModel):
    """Domain-specific readiness weightings and estimate-gate rules."""

    id: str = Field(..., min_length=1)
    name: str = Field(..., min_length=1)
    description: str = Field(..., min_length=1)
    weights: dict[DimensionCategory, int]
    ready_for_estimate_threshold: int = Field(default=75, ge=50, le=100)
    required_dimensions: list[DimensionCategory] = Field(
        default_factory=lambda: ["Deliverables", "Features", "Timeline"]
    )

    @model_validator(mode="after")
    def validate_weights_sum(self) -> "DomainProfile":
        missing = [dim for dim in DIMENSIONS if dim not in self.weights]
        if missing:
            raise ValueError(f"DomainProfile missing dimension weights: {missing}")
        if any(w < 0 for w in self.weights.values()):
            raise ValueError("Dimension weights must be non-negative integers.")
        total = sum(self.weights[dim] for dim in DIMENSIONS)
        if total != 100:
            raise ValueError(
                f"Dimension weights must sum to exactly 100 (got {total})."
            )
        return self


BUILTIN_DOMAIN_PROFILES: dict[str, DomainProfile] = {
    "web_app": DomainProfile(
        id="web_app",
        name="Web Application & SaaS",
        description="Default balanced weights for SaaS platforms, portals, and marketing websites.",
        weights=dict(DIMENSION_WEIGHTS),
        ready_for_estimate_threshold=75,
        required_dimensions=["Deliverables", "Features", "Timeline"],
    ),
    "mobile_app": DomainProfile(
        id="mobile_app",
        name="Mobile App (iOS / Android)",
        description="Places higher emphasis on platform/device constraints and store release DoD.",
        weights={
            "Deliverables": 20,
            "Features": 20,
            "Timeline": 15,
            "Constraints": 20,
            "Content Ownership": 10,
            "Definition of Done": 15,
        },
        ready_for_estimate_threshold=80,
        required_dimensions=["Deliverables", "Features", "Constraints", "Timeline"],
    ),
    "ui_ux": DomainProfile(
        id="ui_ux",
        name="UI/UX & Brand Design",
        description="Prioritizes content/brand asset ownership and visual deliverables.",
        weights={
            "Deliverables": 25,
            "Features": 15,
            "Timeline": 15,
            "Constraints": 10,
            "Content Ownership": 25,
            "Definition of Done": 10,
        },
        ready_for_estimate_threshold=70,
        required_dimensions=["Deliverables", "Content Ownership"],
    ),
    "data_ai": DomainProfile(
        id="data_ai",
        name="Data / AI & Automation",
        description="Emphasizes data constraints, compliance, and measurable acceptance criteria.",
        weights={
            "Deliverables": 20,
            "Features": 20,
            "Timeline": 10,
            "Constraints": 20,
            "Content Ownership": 15,
            "Definition of Done": 15,
        },
        ready_for_estimate_threshold=80,
        required_dimensions=["Deliverables", "Constraints", "Definition of Done"],
    ),
}


@dataclass(frozen=True)
class ReadinessEvaluation:
    """Result of evaluating a brief against a DomainProfile."""

    readiness_index: int
    ready_for_estimate: bool
    blocking_dimensions: list[DimensionCategory]


def resolve_domain_profile(
    profile_id: str = "web_app",
    custom_profile: DomainProfile | None = None,
) -> DomainProfile:
    """Resolve a built-in profile or validate a supplied custom profile."""
    if custom_profile is not None:
        return custom_profile
    if profile_id not in BUILTIN_DOMAIN_PROFILES:
        raise ValueError(
            f"Unknown domain profile '{profile_id}'. Available: {list(BUILTIN_DOMAIN_PROFILES)}"
        )
    return BUILTIN_DOMAIN_PROFILES[profile_id]


def evaluate_readiness_with_profile(
    confirmed_categories: Iterable[DimensionCategory],
    unclear_categories: Iterable[DimensionCategory],
    profile: DomainProfile,
    has_high_contradictions: bool = False,
) -> ReadinessEvaluation:
    """
    Compute weighted Readiness Index (0-100%) and 'Ready for Estimate' gate
    for any DomainProfile without duplicating core scoring rules.
    """
    confirmed_set = set(confirmed_categories)
    unclear_set = set(unclear_categories)

    total = 0.0
    for category in DIMENSIONS:
        weight = profile.weights[category]
        has_confirmed = category in confirmed_set
        has_unclear = category in unclear_set

        if has_confirmed and not has_unclear:
            total += weight * 1.0
        elif has_confirmed and has_unclear:
            total += weight * 0.65
        elif has_unclear:
            total += weight * 0.25

    score = max(0, min(100, round(total)))
    blocking = [dim for dim in profile.required_dimensions if dim not in confirmed_set]
    ready = (
        score >= profile.ready_for_estimate_threshold
        and len(blocking) == 0
        and not has_high_contradictions
    )
    return ReadinessEvaluation(
        readiness_index=score,
        ready_for_estimate=ready,
        blocking_dimensions=blocking,
    )
