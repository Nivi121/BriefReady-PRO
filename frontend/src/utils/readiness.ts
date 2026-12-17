import {
  DIMENSIONS,
  DIMENSION_WEIGHTS,
  UNRESOLVED_SENTINEL,
  type BriefField,
  type DimensionCategory,
  type DomainProfile,
  type GroundedUnclearItem,
} from '../types';

export const BUILTIN_PROFILES: DomainProfile[] = [
  {
    id: 'web_app',
    name: 'Web Application & SaaS',
    description: 'Balanced weights for SaaS platforms, portals, and websites.',
    weights: { ...DIMENSION_WEIGHTS },
    ready_for_estimate_threshold: 75,
    required_dimensions: ['Deliverables', 'Features', 'Timeline'],
  },
  {
    id: 'mobile_app',
    name: 'Mobile App (iOS / Android)',
    description: 'Emphasizes platform constraints and store release DoD.',
    weights: {
      Deliverables: 20,
      Features: 20,
      Timeline: 15,
      Constraints: 20,
      'Content Ownership': 10,
      'Definition of Done': 15,
    },
    ready_for_estimate_threshold: 80,
    required_dimensions: ['Deliverables', 'Features', 'Constraints', 'Timeline'],
  },
  {
    id: 'ui_ux',
    name: 'UI/UX & Brand Design',
    description: 'Prioritizes content/brand asset ownership and deliverables.',
    weights: {
      Deliverables: 25,
      Features: 15,
      Timeline: 15,
      Constraints: 10,
      'Content Ownership': 25,
      'Definition of Done': 10,
    },
    ready_for_estimate_threshold: 70,
    required_dimensions: ['Deliverables', 'Content Ownership'],
  },
  {
    id: 'data_ai',
    name: 'Data / AI & Automation',
    description: 'Emphasizes data constraints, compliance, and acceptance QA.',
    weights: {
      Deliverables: 20,
      Features: 20,
      Timeline: 10,
      Constraints: 20,
      'Content Ownership': 15,
      'Definition of Done': 15,
    },
    ready_for_estimate_threshold: 80,
    required_dimensions: ['Deliverables', 'Constraints', 'Definition of Done'],
  },
];

/**
 * Mirrors backend Stage 4 compute_readiness_index / DomainProfile formula and
 * updates live when users edit brief fields inline or switch domain profiles.
 */
export function calculateLiveReadinessIndex(
  briefFields: Record<DimensionCategory, BriefField>,
  unclearItems: GroundedUnclearItem[],
  profile?: DomainProfile
): number {
  let total = 0;
  const weights = profile?.weights ?? DIMENSION_WEIGHTS;

  for (const category of DIMENSIONS) {
    const weight = weights[category];
    const field = briefFields[category];
    const trimmed = field?.value?.trim() ?? '';
    const isResolved =
      trimmed.length > 0 &&
      trimmed.toLowerCase() !== UNRESOLVED_SENTINEL.toLowerCase();
    const hasUnclear = unclearItems.some((u) => u.category === category);

    if (isResolved && !hasUnclear) {
      total += weight * 1.0;
    } else if (isResolved && hasUnclear) {
      const manuallyConfirmed = field.confirmed_item_ids.length === 0;
      total += weight * (manuallyConfirmed ? 1.0 : 0.65);
    } else if (hasUnclear) {
      total += weight * 0.25;
    }
  }

  return Math.max(0, Math.min(100, Math.round(total)));
}

export function evaluateProfileGate(
  briefFields: Record<DimensionCategory, BriefField>,
  readinessIndex: number,
  profile: DomainProfile,
  hasHighContradictions: boolean
): { readyForEstimate: boolean; blockingDimensions: DimensionCategory[] } {
  const blockingDimensions = profile.required_dimensions.filter((dim) => {
    const val = briefFields[dim]?.value?.trim() ?? '';
    return !val || val.toLowerCase() === UNRESOLVED_SENTINEL.toLowerCase();
  });

  const readyForEstimate =
    readinessIndex >= profile.ready_for_estimate_threshold &&
    blockingDimensions.length === 0 &&
    !hasHighContradictions;

  return { readyForEstimate, blockingDimensions };
}
