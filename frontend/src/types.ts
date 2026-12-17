export type DimensionCategory =
  | 'Deliverables'
  | 'Features'
  | 'Content Ownership'
  | 'Timeline'
  | 'Constraints'
  | 'Definition of Done';

export const DIMENSIONS: DimensionCategory[] = [
  'Deliverables',
  'Features',
  'Content Ownership',
  'Timeline',
  'Constraints',
  'Definition of Done',
];

export const DIMENSION_WEIGHTS: Record<DimensionCategory, number> = {
  Deliverables: 25,
  Features: 20,
  Timeline: 15,
  Constraints: 15,
  'Content Ownership': 15,
  'Definition of Done': 10,
};

export const UNRESOLVED_SENTINEL = 'To be confirmed';

export interface GroundedConfirmedItem {
  id: string;
  category: DimensionCategory;
  label: string;
  value: string;
  source_quote: string;
  start_idx: number;
  end_idx: number;
  verified: boolean;
}

export interface GroundedUnclearItem {
  id: string;
  category: DimensionCategory;
  term: string;
  reason: string;
  source_quote: string;
  start_idx: number;
  end_idx: number;
  verified: boolean;
}

export interface MissingItem {
  id: string;
  category: DimensionCategory;
  label: string;
  impact: string;
}

export interface ClarifyingQuestion {
  id: string;
  priority: 'High' | 'Medium' | 'Low';
  question: string;
  linked_item_id: string;
}

export interface ContradictionItem {
  id: string;
  title: string;
  severity: 'High' | 'Medium';
  reason: string;
  quote_a: string;
  start_idx_a: number;
  end_idx_a: number;
  quote_b: string;
  start_idx_b: number;
  end_idx_b: number;
  question_id: string;
}

export interface BriefField {
  category: DimensionCategory;
  status: 'Confirmed' | 'To be confirmed';
  value: string;
  confirmed_item_ids: string[];
}

export interface ChecklistItem {
  id: string;
  label: string;
  value: string;
  confirmed: boolean;
  source_quote: string | null;
  linked_item_id: string | null;
}

export interface AuditTelemetry {
  quotes_verified: number;
  hallucinations_blocked: number;
  grounding_rate: number;
  latency_ms: number;
}

export interface AnalyzeResponse {
  raw_text: string;
  confirmed: GroundedConfirmedItem[];
  unclear: GroundedUnclearItem[];
  missing: MissingItem[];
  questions: ClarifyingQuestion[];
  contradictions: ContradictionItem[];
  brief_fields: Record<DimensionCategory, BriefField>;
  deliverables_checklist: ChecklistItem[];
  readiness_index: number;
  telemetry: AuditTelemetry;
  mode: 'gemini' | 'offline_fallback' | 'empty_input' | 'static_client_fallback';
}

export interface HighlightSpan {
  id: string;
  kind: 'confirmed' | 'unclear' | 'contradiction';
  start_idx: number;
  end_idx: number;
  label: string;
  targetCardId: string;
  targetTab: 'confirmed' | 'unclear' | 'conflicts';
}

export type RetentionMode = 'ephemeral' | 'persisted_workspace';
export type BriefLifecycleStatus =
  | 'Draft'
  | 'In Clarification'
  | 'Ready for Estimate'
  | 'Approved';

export interface DomainProfile {
  id: string;
  name: string;
  description: string;
  weights: Record<DimensionCategory, number>;
  ready_for_estimate_threshold: number;
  required_dimensions: DimensionCategory[];
}

export interface FieldChange {
  category: DimensionCategory;
  change_type: 'resolved' | 'amended' | 'unchanged' | 'reverted_to_tbc';
  previous_value: string;
  new_value: string;
  trigger_quote: string | null;
  reason: string;
}

export interface VersionDiff {
  from_version: number;
  to_version: number;
  resolved_count: number;
  amended_count: number;
  remaining_tbc_count: number;
  readiness_delta: number;
  field_changes: FieldChange[];
}

export interface MergeReplyResponse {
  version: number;
  status: BriefLifecycleStatus;
  retention_mode: RetentionMode;
  domain_profile_id: string;
  ready_for_estimate: boolean;
  blocking_dimensions: DimensionCategory[];
  merged_brief: AnalyzeResponse;
  diff: VersionDiff;
}
