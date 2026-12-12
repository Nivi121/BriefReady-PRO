import {
  DIMENSIONS,
  DIMENSION_WEIGHTS,
  UNRESOLVED_SENTINEL,
  type BriefField,
  type DimensionCategory,
  type GroundedUnclearItem,
} from '../types';

/**
 * Mirrors backend Stage 4 compute_readiness_index formula and updates live
 * when users edit brief fields inline.
 */
export function calculateLiveReadinessIndex(
  briefFields: Record<DimensionCategory, BriefField>,
  unclearItems: GroundedUnclearItem[]
): number {
  let total = 0;

  for (const category of DIMENSIONS) {
    const weight = DIMENSION_WEIGHTS[category];
    const field = briefFields[category];
    const trimmed = field?.value?.trim() ?? '';
    const isResolved =
      trimmed.length > 0 &&
      trimmed.toLowerCase() !== UNRESOLVED_SENTINEL.toLowerCase();
    const hasUnclear = unclearItems.some((u) => u.category === category);

    if (isResolved && !hasUnclear) {
      total += weight * 1.0;
    } else if (isResolved && hasUnclear) {
      // If user manually edited a field away from 'To be confirmed', grant higher confidence
      const manuallyConfirmed = field.confirmed_item_ids.length === 0;
      total += weight * (manuallyConfirmed ? 0.9 : 0.65);
    } else if (hasUnclear) {
      total += weight * 0.25;
    }
  }

  return Math.max(0, Math.min(100, Math.round(total)));
}
