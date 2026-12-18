import type { AnalyzeResponse } from '../types';

export type PiiCategory = 'EMAIL' | 'PHONE' | 'PERSON' | 'ORG';

export interface ShieldSegment {
  origStart: number;
  origEnd: number;
  maskedStart: number;
  maskedEnd: number;
  isToken: boolean;
  token?: string;
  original?: string;
  category?: PiiCategory;
}

export interface PiiTokenEntry {
  token: string;
  original: string;
  category: PiiCategory;
}

export interface PiiShieldResult {
  originalText: string;
  maskedText: string;
  tokenMap: Record<string, string>;
  entries: PiiTokenEntry[];
  segments: ShieldSegment[];
  enabled: boolean;
}

interface RawMatch {
  start: number;
  end: number;
  original: string;
  category: PiiCategory;
}

const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

// Matches phone numbers with country code (including +91 98765 43210),
// parentheses, separators, or plain 10-digit numbers while excluding currency values & dates.
const PHONE_REGEX =
  /(?<!\$)(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?|\d{2,5}[\s.-])\d{3,5}(?:[\s.-]\d{3,5})?\b|(?<!\d)\d{10}(?!\d)/g;

const NON_PERSON_TOKENS = new Set([
  'team',
  'support',
  'sales',
  'admin',
  'client',
  'user',
  'page',
  'form',
  'site',
  'app',
  'today',
  'now',
  'soon',
  'us',
  'project',
  'scope',
  'brief',
  'stripe',
  'checkout',
  'next',
  'month',
  'week',
]);

// Matches company names with explicit legal suffixes or contextual labels
const ORG_SUFFIX_REGEX =
  /\b([A-Z][A-Za-z0-9&'.-]*(?:\s+[A-Z][A-Za-z0-9&'.-]*){0,3}\s+(?:Inc\.?|LLC|Ltd\.?|Corp\.?|Corporation|GmbH|Co\.|Labs|Studio|Studios|Agency|Technologies|Solutions))\b/g;

const ORG_CONTEXT_REGEX =
  /\b(?:company|client|brand|org|organization|team at|from)\s*:\s*([A-Z][A-Za-z0-9&'.-]*(?:\s+[A-Z][A-Za-z0-9&'.-]*){0,3})/gi;

// Matches explicit personal introductions or salutations/signatures
const PERSON_CONTEXT_REGEX =
  /\b(?:I['’]?m|I am|my name is|this is|signed|regards,|thanks,|cheers,|best,|contact)\s+([A-Z][a-z]{1,20}(?:\s+[A-Z][a-z]{1,20}){1,2})\b/g;

const PERSON_HONORIFIC_REGEX =
  /\b(?:Mr\.?|Ms\.?|Mrs\.?|Dr\.?)\s+([A-Z][a-z]{1,20}(?:\s+[A-Z][a-z]{1,20}){0,2})\b/g;

function collectMatches(text: string): RawMatch[] {
  const candidates: RawMatch[] = [];

  const pushRegexMatches = (
    regex: RegExp,
    category: PiiCategory,
    groupIndex = 0
  ) => {
    regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const value = match[groupIndex];
      if (!value) continue;
      const offsetInFull =
        groupIndex === 0 ? 0 : match[0].indexOf(value);
      const start = match.index + Math.max(0, offsetInFull);
      const end = start + value.length;

      if (category === 'PHONE') {
        const digits = value.replace(/\D/g, '');
        if (digits.length < 7 || digits.length > 15) continue;
      }

      if (category === 'PERSON') {
        const words = value.toLowerCase().split(/\s+/);
        if (words.some((w) => NON_PERSON_TOKENS.has(w))) continue;
      }

      candidates.push({ start, end, original: value, category });
    }
  };

  pushRegexMatches(EMAIL_REGEX, 'EMAIL', 0);
  pushRegexMatches(PHONE_REGEX, 'PHONE', 0);
  pushRegexMatches(ORG_SUFFIX_REGEX, 'ORG', 1);
  pushRegexMatches(ORG_CONTEXT_REGEX, 'ORG', 1);
  pushRegexMatches(PERSON_HONORIFIC_REGEX, 'PERSON', 0);
  pushRegexMatches(PERSON_CONTEXT_REGEX, 'PERSON', 1);

  // Sort by start index ascending, then longer match first
  candidates.sort((a, b) => a.start - b.start || b.end - a.end);

  // Deduplicate overlapping spans greedily
  const accepted: RawMatch[] = [];
  let cursor = 0;
  for (const item of candidates) {
    if (item.start >= cursor) {
      accepted.push(item);
      cursor = item.end;
    }
  }
  return accepted;
}

/**
 * Stage 1: Scan text locally in the browser and replace PII into reversible tokens
 * while building an exact bidirectional character-offset segment map.
 */
export function applyPiiShield(
  originalText: string,
  enabled: boolean,
  existingShield?: PiiShieldResult | null
): PiiShieldResult {
  if (!enabled || !originalText) {
    return {
      originalText,
      maskedText: originalText,
      tokenMap: {},
      entries: [],
      segments: originalText
        ? [
            {
              origStart: 0,
              origEnd: originalText.length,
              maskedStart: 0,
              maskedEnd: originalText.length,
              isToken: false,
            },
          ]
        : [],
      enabled,
    };
  }

  const matches = collectMatches(originalText);
  if (matches.length === 0) {
    return {
      originalText,
      maskedText: originalText,
      tokenMap: {},
      entries: [],
      segments: [
        {
          origStart: 0,
          origEnd: originalText.length,
          maskedStart: 0,
          maskedEnd: originalText.length,
          isToken: false,
        },
      ],
      enabled: true,
    };
  }

  const counters: Record<PiiCategory, number> = {
    EMAIL: 0,
    PHONE: 0,
    PERSON: 0,
    ORG: 0,
  };
  const valueToToken = new Map<string, string>();
  if (existingShield?.enabled) {
    for (const entry of existingShield.entries) {
      counters[entry.category] += 1;
      valueToToken.set(`${entry.category}:${entry.original.toLowerCase()}`, entry.token);
    }
  }
  const tokenMap: Record<string, string> = {};
  const entries: PiiTokenEntry[] = [];
  const segments: ShieldSegment[] = [];

  let maskedOut = '';
  let origCursor = 0;

  for (const m of matches) {
    if (m.start > origCursor) {
      const slice = originalText.slice(origCursor, m.start);
      const maskedStart = maskedOut.length;
      maskedOut += slice;
      segments.push({
        origStart: origCursor,
        origEnd: m.start,
        maskedStart,
        maskedEnd: maskedOut.length,
        isToken: false,
      });
    }

    const dedupeKey = `${m.category}:${m.original.toLowerCase()}`;
    let token = valueToToken.get(dedupeKey);
    if (!token) {
      counters[m.category] += 1;
      token = `[${m.category}_${counters[m.category]}]`;
      valueToToken.set(dedupeKey, token);
      tokenMap[token] = m.original;
      entries.push({ token, original: m.original, category: m.category });
    }

    const maskedStart = maskedOut.length;
    maskedOut += token;
    segments.push({
      origStart: m.start,
      origEnd: m.end,
      maskedStart,
      maskedEnd: maskedOut.length,
      isToken: true,
      token,
      original: m.original,
      category: m.category,
    });
    origCursor = m.end;
  }

  if (origCursor < originalText.length) {
    const tail = originalText.slice(origCursor);
    const maskedStart = maskedOut.length;
    maskedOut += tail;
    segments.push({
      origStart: origCursor,
      origEnd: originalText.length,
      maskedStart,
      maskedEnd: maskedOut.length,
      isToken: false,
    });
  }

  return {
    originalText,
    maskedText: maskedOut,
    tokenMap,
    entries,
    segments,
    enabled: true,
  };
}

/**
 * Maps a [maskedStart, maskedEnd) range returned by the backend back onto
 * exact [origStart, origEnd) character offsets in originalText without drift.
 */
export function mapMaskedRangeToOriginal(
  maskedStart: number,
  maskedEnd: number,
  segments: ShieldSegment[]
): [number, number] {
  if (segments.length === 0) return [maskedStart, maskedEnd];

  let origStart = maskedStart;
  let origEnd = maskedEnd;
  let foundStart = false;
  let foundEnd = false;

  for (const seg of segments) {
    if (!foundStart && maskedStart >= seg.maskedStart && maskedStart < seg.maskedEnd) {
      origStart = seg.isToken
        ? seg.origStart
        : seg.origStart + (maskedStart - seg.maskedStart);
      foundStart = true;
    }

    if (!foundEnd && maskedEnd > seg.maskedStart && maskedEnd <= seg.maskedEnd) {
      origEnd = seg.isToken
        ? seg.origEnd
        : seg.origStart + (maskedEnd - seg.maskedStart);
      foundEnd = true;
    }

    if (foundStart && foundEnd) break;
  }

  return [origStart, Math.max(origStart, origEnd)];
}

export function rehydrateText(
  text: string,
  tokenMap: Record<string, string>
): string {
  if (!text || Object.keys(tokenMap).length === 0) return text;
  let result = text;
  for (const [token, original] of Object.entries(tokenMap)) {
    result = result.split(token).join(original);
  }
  return result;
}

/**
 * Re-hydrates all PII tokens and maps all character offsets back to originalText
 * so highlights align cleanly in the UI without shifting.
 */
export function rehydrateAnalysisResponse(
  response: AnalyzeResponse,
  shield: PiiShieldResult
): AnalyzeResponse {
  if (!shield.enabled || shield.entries.length === 0) {
    return response;
  }

  const { tokenMap, segments, originalText } = shield;

  const confirmed = response.confirmed.map((item) => {
    const [origStart, origEnd] = mapMaskedRangeToOriginal(
      item.start_idx,
      item.end_idx,
      segments
    );
    return {
      ...item,
      label: rehydrateText(item.label, tokenMap),
      value: rehydrateText(item.value, tokenMap),
      source_quote: originalText.slice(origStart, origEnd),
      start_idx: origStart,
      end_idx: origEnd,
    };
  });

  const unclear = response.unclear.map((item) => {
    const [origStart, origEnd] = mapMaskedRangeToOriginal(
      item.start_idx,
      item.end_idx,
      segments
    );
    return {
      ...item,
      term: rehydrateText(item.term, tokenMap),
      reason: rehydrateText(item.reason, tokenMap),
      source_quote: originalText.slice(origStart, origEnd),
      start_idx: origStart,
      end_idx: origEnd,
    };
  });

  const contradictions = response.contradictions.map((c) => {
    const [aStart, aEnd] = mapMaskedRangeToOriginal(
      c.start_idx_a,
      c.end_idx_a,
      segments
    );
    const [bStart, bEnd] = mapMaskedRangeToOriginal(
      c.start_idx_b,
      c.end_idx_b,
      segments
    );
    return {
      ...c,
      reason: rehydrateText(c.reason, tokenMap),
      quote_a: originalText.slice(aStart, aEnd),
      start_idx_a: aStart,
      end_idx_a: aEnd,
      quote_b: originalText.slice(bStart, bEnd),
      start_idx_b: bStart,
      end_idx_b: bEnd,
    };
  });

  const questions = response.questions.map((q) => ({
    ...q,
    question: rehydrateText(q.question, tokenMap),
  }));

  const brief_fields = { ...response.brief_fields };
  for (const key of Object.keys(brief_fields) as Array<keyof typeof brief_fields>) {
    brief_fields[key] = {
      ...brief_fields[key],
      value: rehydrateText(brief_fields[key].value, tokenMap),
    };
  }

  const deliverables_checklist = response.deliverables_checklist.map((item) => ({
    ...item,
    label: rehydrateText(item.label, tokenMap),
    value: rehydrateText(item.value, tokenMap),
    source_quote: item.source_quote
      ? rehydrateText(item.source_quote, tokenMap)
      : null,
  }));

  return {
    ...response,
    raw_text: originalText,
    confirmed,
    unclear,
    questions,
    contradictions,
    brief_fields,
    deliverables_checklist,
  };
}
