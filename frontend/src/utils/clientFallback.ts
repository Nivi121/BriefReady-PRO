import {
  DIMENSIONS,
  DIMENSION_WEIGHTS,
  UNRESOLVED_SENTINEL,
  type AnalyzeResponse,
  type BriefField,
  type ChecklistItem,
  type ClarifyingQuestion,
  type ContradictionItem,
  type DimensionCategory,
  type DomainProfile,
  type FieldChange,
  type GroundedConfirmedItem,
  type GroundedUnclearItem,
  type MergeReplyResponse,
  type MissingItem,
  type RetentionMode,
} from '../types';
import { BUILTIN_PROFILES, evaluateProfileGate } from './readiness';

const DEFAULT_MISSING_IMPACTS: Record<DimensionCategory, [string, string]> = {
  Deliverables: [
    'Core Deliverables',
    'Final outputs and artifact scope are unconfirmed, risking scope creep.',
  ],
  Features: [
    'Functional Scope',
    'Required functionality and user workflows are not explicitly defined.',
  ],
  'Content Ownership': [
    'Copy, Media & Assets',
    'Unclear whether client or delivery team supplies text, images, and branding.',
  ],
  Timeline: [
    'Schedule & Milestones',
    'Delivery dates and launch deadlines are unspecified, blocking resource planning.',
  ],
  Constraints: [
    'Budget, Tech & Compliance',
    'Technical, budget, hosting, or platform constraints are not confirmed.',
  ],
  'Definition of Done': [
    'Acceptance Criteria',
    'No sign-off criteria or testing standards were provided to close the project.',
  ],
};

interface CueMatch {
  quote: string;
  start_idx: number;
  end_idx: number;
}

const NEGATION_WINDOW_RE =
  /(?:\b(?:no|not|without|skip|exclude|excluding|never)\b|don['’]?t\s+(?:need|want)|do\s+not\s+(?:need|want))[^.!?\n]{0,45}$/i;

function isNegatedMatch(rawText: string, startIdx: number): boolean {
  const clauseStart = Math.max(0, startIdx - 55);
  let prefix = rawText.slice(clauseStart, startIdx);
  for (const sep of ['.', '!', '?', '\n', ';']) {
    const pos = prefix.lastIndexOf(sep);
    if (pos !== -1) prefix = prefix.slice(pos + 1);
  }
  return NEGATION_WINDOW_RE.test(prefix);
}

function findCues(
  rawText: string,
  patterns: RegExp[],
  filterNegated = false
): CueMatch[] {
  const matches: CueMatch[] = [];
  const occupied: Array<[number, number]> = [];

  for (const basePat of patterns) {
    const flags = basePat.flags.includes('g') ? basePat.flags : `${basePat.flags}g`;
    const pat = new RegExp(basePat.source, flags);
    let m: RegExpExecArray | null;
    while ((m = pat.exec(rawText)) !== null) {
      const start = m.index;
      if (filterNegated && isNegatedMatch(rawText, start)) continue;
      const end = start + m[0].length;
      const overlaps = occupied.some(([oStart, oEnd]) => !(end <= oStart || start >= oEnd));
      if (!overlaps) {
        occupied.push([start, end]);
        matches.push({ quote: m[0], start_idx: start, end_idx: end });
      }
    }
  }
  matches.sort((a, b) => a.start_idx - b.start_idx);
  return matches;
}

/**
 * Zero-hallucination client-side pipeline used only when static drag-and-drop
 * hosting has no reachable /api/analyze backend.
 */
export function runStaticClientFallback(rawText: string): AnalyzeResponse {
  const t0 = performance.now();

  if (!rawText || !rawText.trim()) {
    const missing: MissingItem[] = [];
    const questions: ClarifyingQuestion[] = [];
    const brief_fields = {} as Record<DimensionCategory, BriefField>;

    DIMENSIONS.forEach((category, idx) => {
      const [label, impact] = DEFAULT_MISSING_IMPACTS[category];
      const mId = `miss-${idx + 1}`;
      missing.push({ id: mId, category, label, impact });
      questions.push({
        id: `q-${idx + 1}`,
        priority: category === 'Deliverables' || category === 'Timeline' ? 'High' : 'Medium',
        question: `What are the specific requirements for ${category} (${label})?`,
        linked_item_id: mId,
      });
      brief_fields[category] = {
        category,
        status: 'To be confirmed',
        value: UNRESOLVED_SENTINEL,
        confirmed_item_ids: [],
      };
    });

    return {
      raw_text: rawText,
      confirmed: [],
      unclear: [],
      missing,
      questions,
      contradictions: [],
      brief_fields,
      deliverables_checklist: [
        {
          id: 'deliv-tbc',
          label: 'Deliverables',
          value: UNRESOLVED_SENTINEL,
          confirmed: false,
          source_quote: null,
          linked_item_id: null,
        },
      ],
      readiness_index: 0,
      telemetry: {
        quotes_verified: 0,
        hallucinations_blocked: 0,
        grounding_rate: 100.0,
        latency_ms: Math.round((performance.now() - t0) * 100) / 100,
      },
      mode: 'empty_input',
    };
  }

  const confirmed: GroundedConfirmedItem[] = [];
  const unclear: GroundedUnclearItem[] = [];
  const missing: MissingItem[] = [];
  const questions: ClarifyingQuestion[] = [];

  const deliverablePatterns: Array<[RegExp, string, string]> = [
    [/\be[\s-]?com+erce\s+site\b|\becomerce\s+site\b/i, 'E-Commerce Site', 'E-commerce website'],
    [/\bwebsite\b/i, 'Website', 'Website'],
    [/\bweb\s+app\b/i, 'Web Application', 'Web application'],
    [/\blanding\s+page\b/i, 'Landing Page', 'Landing page'],
    [/\bmobile\s+app\b/i, 'Mobile App', 'Mobile app'],
    [/\bportfolio\b/i, 'Portfolio Site', 'Portfolio'],
  ];

  for (const [pat, label, value] of deliverablePatterns) {
    const m = pat.exec(rawText);
    if (m) {
      confirmed.push({
        id: `conf-deliv-${confirmed.length + 1}`,
        category: 'Deliverables',
        label,
        value,
        source_quote: m[0],
        start_idx: m.index,
        end_idx: m.index + m[0].length,
        verified: true,
      });
    }
  }

  const featurePatterns: Array<[RegExp, string, string]> = [
    [/\buser\s+login\b|\blogin\b/i, 'Authentication', 'User login'],
    [/\bauthentication\b/i, 'Authentication', 'User authentication'],
    [/\badmin\s+dashboard\b|\bdashboard\b/i, 'Admin Dashboard', 'Admin dashboard'],
    [/\bstripe(?:\s+checkout)?\b/i, 'Payments', 'Stripe checkout'],
    [/\bcheckout\b/i, 'Checkout', 'Checkout flow'],
    [/\bshopping\s+cart\b/i, 'Shopping Cart', 'Shopping cart'],
    [/\bprod[u]?ct\s+catalog\b/i, 'Product Catalog', 'Product catalog'],
    [/\bcontact\s+form\b/i, 'Contact Form', 'Contact form'],
    [/\bmulti[\s-]?vendor\b/i, 'Marketplace', 'Multi-vendor support'],
    [/\breal[\s-]?time\s+chat\b/i, 'Real-Time Chat', 'Real-time chat'],
    [/\bai\s+chatbot\b|\bchatbot\b/i, 'AI Chatbot', 'AI chatbot'],
    [/\brole[\s-]?based\b/i, 'Access Control', 'Role-based permissions'],
  ];

  for (const [pat, label, value] of featurePatterns) {
    const m = pat.exec(rawText);
    if (m && !isNegatedMatch(rawText, m.index)) {
      confirmed.push({
        id: `conf-feat-${confirmed.length + 1}`,
        category: 'Features',
        label,
        value,
        source_quote: m[0],
        start_idx: m.index,
        end_idx: m.index + m[0].length,
        verified: true,
      });
    }
  }

  const constraintPatterns: Array<[RegExp, string, string]> = [
    [/\b(?:1[\s-]?page|one[\s-]?page|single[\s-]?page)\b/i, 'Page Count', '1-page layout'],
    [/(?:(?:USD|EUR|GBP|INR)\s?|[$€£₹]\s?)\d[\d,]*(?:\.\d{1,2})?(?:[kKmM])?\b/i, 'Budget Cap', 'Explicit budget figure'],
  ];

  for (const [pat, label, val] of constraintPatterns) {
    const m = pat.exec(rawText);
    if (m) {
      confirmed.push({
        id: `conf-const-${confirmed.length + 1}`,
        category: 'Constraints',
        label,
        value: label === 'Budget Cap' ? m[0] : val,
        source_quote: m[0],
        start_idx: m.index,
        end_idx: m.index + m[0].length,
        verified: true,
      });
    }
  }

  const timelineMatch =
    /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:,?\s+\d{4})?\b/i.exec(
      rawText
    );
  if (timelineMatch) {
    confirmed.push({
      id: 'conf-time-1',
      category: 'Timeline',
      label: 'Target Date',
      value: timelineMatch[0],
      source_quote: timelineMatch[0],
      start_idx: timelineMatch.index,
      end_idx: timelineMatch.index + timelineMatch[0].length,
      verified: true,
    });
  }

  const contentMatch =
    /\b(?:we|our\s+team|client)\s+(?:will\s+)?(?:provide|supply|send)\s+(?:all\s+)?(?:copy|content|text|images|photos|branding)(?:\s+and\s+(?:copy|content|text|images|photos|branding))?\b/i.exec(
      rawText
    );
  if (contentMatch) {
    confirmed.push({
      id: 'conf-content-1',
      category: 'Content Ownership',
      label: 'Client-Supplied Content',
      value: contentMatch[0],
      source_quote: contentMatch[0],
      start_idx: contentMatch.index,
      end_idx: contentMatch.index + contentMatch[0].length,
      verified: true,
    });
  }

  const dodMatch =
    /\b(?:WCAG\s+AA(?:\s+checks)?|mobile\s+(?:Safari\s+)?QA|automated\s+tests|unit\s+tests|sign-?off\s+after\s+QA)\b/i.exec(
      rawText
    );
  if (dodMatch) {
    confirmed.push({
      id: 'conf-dod-1',
      category: 'Definition of Done',
      label: 'QA & Acceptance',
      value: dodMatch[0],
      source_quote: dodMatch[0],
      start_idx: dodMatch.index,
      end_idx: dodMatch.index + dodMatch[0].length,
      verified: true,
    });
  }

  const unclearPatterns: Array<[RegExp, DimensionCategory, string]> = [
    [/\bmodern\b/i, 'Features', 'Subjective aesthetic term with no design reference or brand guide.'],
    [/\bsimple\b/i, 'Constraints', 'Relative complexity term that conflicts if multi-screen features are needed.'],
    [/\bclean(?:\s+look)?\b/i, 'Features', 'Subjective visual style without examples or UI guidelines.'],
    [/\bquickly\b|\bquick\b/i, 'Timeline', 'No concrete launch date, sprint count, or target week specified.'],
    [/\basap\b/i, 'Timeline', 'Urgency stated without an actual calendar deadline.'],
    [/\bsoon\b/i, 'Timeline', 'Ambiguous timeframe with no delivery date.'],
    [/\blow[\s-]?budget\b|\bcheap(?:ly)?\b|\bkinda\s+tight\b/i, 'Constraints', 'Budget tier stated without a firm approved range.'],
    [/\bidk\s+if\s+shopify\s+or\s+custom\s+yet\b/i, 'Constraints', 'Platform architecture undecided between Shopify and custom build.'],
    [/\bnot\s+sure\s+who\s+writes\s+it\b|\bmaybe\s+later\b/i, 'Content Ownership', 'Content and branding ownership not yet assigned.'],
    [/\blmk\s+when\s+u\s+can\s+start\b/i, 'Timeline', 'Start date and launch target remain open-ended.'],
  ];

  for (const [pat, category, reason] of unclearPatterns) {
    const m = pat.exec(rawText);
    if (m) {
      const uId = `unc-${unclear.length + 1}`;
      unclear.push({
        id: uId,
        category,
        term: m[0],
        reason,
        source_quote: m[0],
        start_idx: m.index,
        end_idx: m.index + m[0].length,
        verified: true,
      });
      questions.push({
        id: `q-unc-${questions.length + 1}`,
        priority: category === 'Timeline' ? 'High' : 'Medium',
        question: `What specific criteria or target do you mean by "${m[0]}" (${category})?`,
        linked_item_id: uId,
      });
    }
  }

  const confirmedCats = new Set(confirmed.map((c) => c.category));
  for (const category of DIMENSIONS) {
    if (!confirmedCats.has(category)) {
      const [label, impact] = DEFAULT_MISSING_IMPACTS[category];
      const mId = `miss-${missing.length + 1}`;
      missing.push({ id: mId, category, label, impact });
      questions.push({
        id: `q-miss-${questions.length + 1}`,
        priority:
          category === 'Deliverables' ||
          category === 'Timeline' ||
          category === 'Content Ownership'
            ? 'High'
            : 'Medium',
        question: `Could you clarify ${label} under ${category}?`,
        linked_item_id: mId,
      });
    }
  }

  // Stage 4 Contradictions
  const simplicityCues = findCues(rawText, [
    /\b(?:1[\s-]?page|one[\s-]?page|single[\s-]?page)\b/i,
    /\bsimple\b/i,
    /\bbasic\b/i,
    /\bminimal(?:ist)?\b/i,
    /\blightweight\b/i,
    /\blanding\s+page\b/i,
    /\bmvp\b/i,
  ]);
  const urgencyCues = findCues(rawText, [
    /\bquickly\b/i,
    /\bquick\b/i,
    /\basap\b/i,
    /\burgent(?:ly)?\b/i,
    /\btomorrow\b/i,
    /\bthis\s+week\b/i,
  ]);
  const budgetCues = findCues(rawText, [
    /\blow[\s-]?budget\b/i,
    /\btight\s+budget\b/i,
    /\bsmall\s+budget\b/i,
    /\bcheap(?:ly)?\b/i,
  ]);
  const complexityCues = findCues(
    rawText,
    [
      /\buser\s+login\b/i,
      /\badmin\s+dashboard\b/i,
      /\badmin\s+panel\b/i,
      /\bstripe(?:\s+checkout)?\b/i,
      /\bcheckout\b/i,
      /\bmulti[\s-]?vendor\b/i,
      /\bmarketplace\b/i,
      /\be[\s-]?commerce\b/i,
      /\bshopping\s+cart\b/i,
      /\bpayments?\b/i,
      /\bauthentication\b/i,
      /\buser\s+accounts?\b/i,
      /\breal[\s-]?time\s+chat\b/i,
      /\bai\s+chatbot\b/i,
      /\bchatbot\b/i,
      /\brole[\s-]?based\b/i,
      /\bdashboard\b/i,
      /\blogin\b/i,
    ],
    true
  );

  const contradictions: ContradictionItem[] = [];
  if (complexityCues.length > 0) {
    const complexSummary = complexityCues
      .slice(0, 3)
      .map((c) => `"${c.quote}"`)
      .join(', ');
    const primaryComplex = complexityCues[0];

    if (simplicityCues.length > 0) {
      const cueA = simplicityCues[0];
      const conflictId = 'conflict-scope-simplicity';
      const qId = 'q-conflict-scope-simplicity';
      contradictions.push({
        id: conflictId,
        title: 'Scope vs. Simplicity Contradiction',
        severity: 'High',
        reason: `Client requests a "${cueA.quote}" build alongside complex architecture cues (${complexSummary}) requiring auth, state, or integrations.`,
        quote_a: cueA.quote,
        start_idx_a: cueA.start_idx,
        end_idx_a: cueA.end_idx,
        quote_b: primaryComplex.quote,
        start_idx_b: primaryComplex.start_idx,
        end_idx_b: primaryComplex.end_idx,
        question_id: qId,
      });
      questions.unshift({
        id: qId,
        priority: 'High',
        question: `You mentioned "${cueA.quote}" as well as ${complexSummary}. Should we scope an initial single-page MVP first, or plan a full multi-view application?`,
        linked_item_id: conflictId,
      });
    }

    if (budgetCues.length > 0) {
      const cueA = budgetCues[0];
      const conflictId = 'conflict-budget-complexity';
      const qId = 'q-conflict-budget-complexity';
      contradictions.push({
        id: conflictId,
        title: 'Budget vs. Feature Complexity Contradiction',
        severity: 'High',
        reason: `A "${cueA.quote}" constraint conflicts with custom backend/payment requirements (${complexSummary}).`,
        quote_a: cueA.quote,
        start_idx_a: cueA.start_idx,
        end_idx_a: cueA.end_idx,
        quote_b: primaryComplex.quote,
        start_idx_b: primaryComplex.start_idx,
        end_idx_b: primaryComplex.end_idx,
        question_id: qId,
      });
      questions.unshift({
        id: qId,
        priority: 'High',
        question: `Given the "${cueA.quote}" constraint, which features among ${complexSummary} are mandatory for v1 versus deferred to phase 2?`,
        linked_item_id: conflictId,
      });
    }

    if (urgencyCues.length > 0) {
      const cueA = urgencyCues[0];
      const cueB =
        complexityCues.length > 1
          ? complexityCues[complexityCues.length - 1]
          : primaryComplex;
      const conflictId = 'conflict-timeline-complexity';
      const qId = 'q-conflict-timeline-complexity';
      contradictions.push({
        id: conflictId,
        title: 'Timeline vs. Engineering Scope Risk',
        severity: 'High',
        reason: `Urgent delivery cue "${cueA.quote}" may be incompatible with building and testing ${complexSummary}.`,
        quote_a: cueA.quote,
        start_idx_a: cueA.start_idx,
        end_idx_a: cueA.end_idx,
        quote_b: cueB.quote,
        start_idx_b: cueB.start_idx,
        end_idx_b: cueB.end_idx,
        question_id: qId,
      });
      questions.unshift({
        id: qId,
        priority: 'High',
        question: `To meet the "${cueA.quote}" timeline, what is the hard target launch date, and can complex modules (${complexSummary}) be phased?`,
        linked_item_id: conflictId,
      });
    }
  }

  const brief_fields = {} as Record<DimensionCategory, BriefField>;
  let readinessTotal = 0;

  for (const category of DIMENSIONS) {
    const items = confirmed.filter((c) => c.category === category);
    const hasUnclear = unclear.some((u) => u.category === category);
    const weight = DIMENSION_WEIGHTS[category];

    if (items.length > 0) {
      brief_fields[category] = {
        category,
        status: 'Confirmed',
        value: items.map((i) => `${i.label}: ${i.value}`).join('; '),
        confirmed_item_ids: items.map((i) => i.id),
      };
      readinessTotal += weight * (hasUnclear ? 0.65 : 1.0);
    } else {
      brief_fields[category] = {
        category,
        status: 'To be confirmed',
        value: UNRESOLVED_SENTINEL,
        confirmed_item_ids: [],
      };
      if (hasUnclear) readinessTotal += weight * 0.25;
    }
  }

  const delivItems = confirmed.filter((c) => c.category === 'Deliverables');
  const deliverables_checklist: ChecklistItem[] =
    delivItems.length > 0
      ? delivItems.map((d) => ({
          id: `chk-${d.id}`,
          label: d.label,
          value: d.value,
          confirmed: true,
          source_quote: d.source_quote,
          linked_item_id: d.id,
        }))
      : [
          {
            id: 'deliv-tbc',
            label: 'Deliverables',
            value: UNRESOLVED_SENTINEL,
            confirmed: false,
            source_quote: null,
            linked_item_id: null,
          },
        ];

  return {
    raw_text: rawText,
    confirmed,
    unclear,
    missing,
    questions,
    contradictions,
    brief_fields,
    deliverables_checklist,
    readiness_index: Math.max(0, Math.min(100, Math.round(readinessTotal))),
    telemetry: {
      quotes_verified: confirmed.length + unclear.length,
      hallucinations_blocked: 0,
      grounding_rate: 100.0,
      latency_ms: Math.round((performance.now() - t0) * 100) / 100,
    },
    mode: 'static_client_fallback',
  };
}

/**
 * Browser-side multi-turn reply merger used only on static drag-and-drop hosting
 * when /api/analyze/merge is unavailable.
 */
export function mergeStaticClientFallback(params: {
  previousBrief: AnalyzeResponse;
  previousVersion: number;
  clientReply: string;
  profile?: DomainProfile;
  retentionMode?: RetentionMode;
}): MergeReplyResponse {
  const {
    previousBrief,
    previousVersion,
    clientReply,
    profile = BUILTIN_PROFILES[0],
    retentionMode = 'ephemeral',
  } = params;

  const t0 = performance.now();
  const nextVersion = previousVersion + 1;
  const prefix = `v${nextVersion}`;
  const offsetBase = previousBrief.raw_text.length + (previousBrief.raw_text ? 2 : 0);
  const combinedRaw = previousBrief.raw_text
    ? `${previousBrief.raw_text}\n\n${clientReply}`
    : clientReply;

  const replyResult = runStaticClientFallback(clientReply);
  const newConfirmed: GroundedConfirmedItem[] = replyResult.confirmed.map((c) => ({
    ...c,
    id: `${prefix}-${c.id}`,
    start_idx: offsetBase + c.start_idx,
    end_idx: offsetBase + c.end_idx,
  }));
  const newUnclear: GroundedUnclearItem[] = replyResult.unclear.map((u) => ({
    ...u,
    id: `${prefix}-${u.id}`,
    start_idx: offsetBase + u.start_idx,
    end_idx: offsetBase + u.end_idx,
  }));

  const mergedConfirmed = [...previousBrief.confirmed, ...newConfirmed];
  const resolvedReplyCats = new Set(newConfirmed.map((c) => c.category));
  const mergedUnclear = [
    ...previousBrief.unclear.filter((u) => !resolvedReplyCats.has(u.category)),
    ...newUnclear,
  ];
  const mergedConfirmedCats = new Set(mergedConfirmed.map((c) => c.category));
  const mergedMissing = previousBrief.missing.filter(
    (m) => !mergedConfirmedCats.has(m.category)
  );

  const mergedFields = {} as Record<DimensionCategory, BriefField>;
  let readinessTotal = 0;

  for (const category of DIMENSIONS) {
    const items = mergedConfirmed.filter((c) => c.category === category);
    const hasUnclear = mergedUnclear.some((u) => u.category === category);
    const weight = profile.weights[category];

    if (items.length > 0) {
      mergedFields[category] = {
        category,
        status: 'Confirmed',
        value: items.map((i) => `${i.label}: ${i.value}`).join('; '),
        confirmed_item_ids: items.map((i) => i.id),
      };
      readinessTotal += weight * (hasUnclear ? 0.65 : 1.0);
    } else {
      mergedFields[category] = {
        category,
        status: 'To be confirmed',
        value: UNRESOLVED_SENTINEL,
        confirmed_item_ids: [],
      };
      if (hasUnclear) readinessTotal += weight * 0.25;
    }
  }

  const nextReadiness = Math.max(0, Math.min(100, Math.round(readinessTotal)));
  const combinedCheck = runStaticClientFallback(combinedRaw);
  let contradictions = combinedCheck.contradictions;

  const resolvedConflictIds = new Set<string>();
  if (
    resolvedReplyCats.has('Timeline') &&
    !newUnclear.some((u) => u.category === 'Timeline')
  ) {
    resolvedConflictIds.add('conflict-timeline-complexity');
  }
  if (
    newConfirmed.some(
      (c) => c.category === 'Constraints' && c.label.toLowerCase().includes('budget')
    ) &&
    !newUnclear.some((u) => u.category === 'Constraints')
  ) {
    resolvedConflictIds.add('conflict-budget-complexity');
  }
  if (resolvedConflictIds.size > 0) {
    contradictions = contradictions.filter((c) => !resolvedConflictIds.has(c.id));
  }

  const fieldChanges: FieldChange[] = [];
  let resolvedCount = 0;
  let amendedCount = 0;
  let remainingTbcCount = 0;

  for (const category of DIMENSIONS) {
    const prevField = previousBrief.brief_fields[category];
    const currField = mergedFields[category];
    const quote = newConfirmed.find((c) => c.category === category)?.source_quote ?? null;
    const wasTbc =
      prevField.status === 'To be confirmed' || prevField.value === UNRESOLVED_SENTINEL;
    const isTbc =
      currField.status === 'To be confirmed' || currField.value === UNRESOLVED_SENTINEL;

    if (isTbc) remainingTbcCount += 1;

    let changeType: FieldChange['change_type'] = 'unchanged';
    let reason = 'No verified updates in reply.';
    if (wasTbc && !isTbc) {
      resolvedCount += 1;
      changeType = 'resolved';
      reason = 'Resolved from "To be confirmed" via grounded client reply.';
    } else if (prevField.value !== currField.value) {
      amendedCount += 1;
      changeType = 'amended';
      reason = 'Appended newly grounded details from client reply.';
    }

    fieldChanges.push({
      category,
      change_type: changeType,
      previous_value: prevField.value,
      new_value: currField.value,
      trigger_quote: quote,
      reason,
    });
  }

  const delivItems = mergedConfirmed.filter((c) => c.category === 'Deliverables');
  const mergedChecklist: ChecklistItem[] =
    delivItems.length > 0
      ? delivItems.map((d) => ({
          id: `chk-${d.id}`,
          label: d.label,
          value: d.value,
          confirmed: true,
          source_quote: d.source_quote,
          linked_item_id: d.id,
        }))
      : [
          {
            id: 'deliv-tbc',
            label: 'Deliverables',
            value: UNRESOLVED_SENTINEL,
            confirmed: false,
            source_quote: null,
            linked_item_id: null,
          },
        ];

  const survivingIds = new Set([
    ...mergedConfirmed.map((c) => c.id),
    ...mergedUnclear.map((u) => u.id),
    ...mergedMissing.map((m) => m.id),
  ]);
  const carriedQuestions = previousBrief.questions.filter((q) =>
    survivingIds.has(q.linked_item_id)
  );
  const staleMissingIds = new Set(
    replyResult.missing
      .filter((m) => mergedConfirmedCats.has(m.category))
      .map((m) => m.id)
  );
  const newQuestions = replyResult.questions
    .filter((q) => !staleMissingIds.has(q.linked_item_id))
    .map((q) => ({
      ...q,
      id: `${prefix}-${q.id}`,
    }));

  const gate = evaluateProfileGate(
    mergedFields,
    nextReadiness,
    profile,
    contradictions.some((c) => c.severity === 'High')
  );

  const mergedBrief: AnalyzeResponse = {
    raw_text: combinedRaw,
    confirmed: mergedConfirmed,
    unclear: mergedUnclear,
    missing: mergedMissing,
    questions: [...carriedQuestions, ...newQuestions],
    contradictions,
    brief_fields: mergedFields,
    deliverables_checklist: mergedChecklist,
    readiness_index: nextReadiness,
    telemetry: {
      quotes_verified: mergedConfirmed.length + mergedUnclear.length,
      hallucinations_blocked: previousBrief.telemetry.hallucinations_blocked,
      grounding_rate: 100.0,
      latency_ms: Math.round((performance.now() - t0) * 100) / 100,
    },
    mode: 'static_client_fallback',
  };

  return {
    version: nextVersion,
    status: gate.readyForEstimate
      ? 'Ready for Estimate'
      : mergedConfirmed.length > 0
        ? 'In Clarification'
        : 'Draft',
    retention_mode: retentionMode,
    domain_profile_id: profile.id,
    ready_for_estimate: gate.readyForEstimate,
    blocking_dimensions: gate.blockingDimensions,
    merged_brief: mergedBrief,
    diff: {
      from_version: previousVersion,
      to_version: nextVersion,
      resolved_count: resolvedCount,
      amended_count: amendedCount,
      remaining_tbc_count: remainingTbcCount,
      readiness_delta: nextReadiness - previousBrief.readiness_index,
      field_changes: fieldChanges,
    },
  };
}
