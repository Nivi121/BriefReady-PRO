import { applyPiiShield, type PiiShieldResult } from './piiShield';

export type EnterpriseEntityCategory =
  | 'CODENAME'
  | 'INTERNAL_URL'
  | 'API_SECRET'
  | 'PRICING';

export interface CustomRedactionConfig {
  enablePiiShield: boolean;
  redactInternalUrls: boolean;
  redactApiSecrets: boolean;
  redactPricingTerms: boolean;
  projectCodenames: string[];
}

export interface RedactionSummaryEntry {
  token: string;
  category: string;
  previewMask: string;
}

export interface PreSendPayloadPreview {
  originalBytes: number;
  maskedBytes: number;
  totalRedactions: number;
  piiShield: PiiShieldResult;
  enterpriseTokenMap: Record<string, string>;
  redactedText: string;
  entries: RedactionSummaryEntry[];
  payloadJson: string;
  retentionMode: 'ephemeral' | 'persisted_workspace';
}

const INTERNAL_URL_REGEX =
  /\bhttps?:\/\/(?:localhost(?::\d+)?|127\.0\.0\.1(?::\d+)?|[a-z0-9.-]+\.(?:internal|local|corp|lan)(?::\d+)?)(?:\/[^\s]*)?/gi;

const API_SECRET_REGEX =
  /\b(?:sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,}|Bearer\s+[A-Za-z0-9._-]{16,})\b/g;

const PRICING_REGEX =
  /(?:USD|EUR|GBP|INR|\$|€|£)\s?\d[\d,]*(?:\.\d{1,2})?(?:[kKmM])?(?:\s*(?:\/mo|\/month|per\s+month|fixed|retainer))?/g;

function escapeRegex(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function redactPattern(
  text: string,
  regex: RegExp,
  category: EnterpriseEntityCategory,
  counters: Record<EnterpriseEntityCategory, number>,
  tokenMap: Record<string, string>,
  entries: RedactionSummaryEntry[]
): string {
  const valueToToken = new Map<string, string>();
  return text.replace(regex, (match) => {
    const key = `${category}:${match.toLowerCase()}`;
    let token = valueToToken.get(key);
    if (!token) {
      counters[category] += 1;
      token = `[${category}_${counters[category]}]`;
      valueToToken.set(key, token);
      tokenMap[token] = match;
      entries.push({
        token,
        category,
        previewMask: `${match.slice(0, 2)}•••`,
      });
    }
    return token;
  });
}

/**
 * Composes Stage 1 PII Shield with enterprise entity redaction and produces
 * an inspectable pre-send payload preview before any data leaves the browser.
 */
export function buildPreSendPreview(
  rawText: string,
  config: CustomRedactionConfig,
  retentionMode: 'ephemeral' | 'persisted_workspace' = 'ephemeral'
): PreSendPayloadPreview {
  const piiResult = applyPiiShield(rawText, config.enablePiiShield);
  let text = piiResult.maskedText;

  const counters: Record<EnterpriseEntityCategory, number> = {
    CODENAME: 0,
    INTERNAL_URL: 0,
    API_SECRET: 0,
    PRICING: 0,
  };
  const enterpriseTokenMap: Record<string, string> = {};
  const entries: RedactionSummaryEntry[] = piiResult.entries.map((e) => ({
    token: e.token,
    category: e.category,
    previewMask: `${e.original.slice(0, 2)}•••`,
  }));

  if (config.redactApiSecrets) {
    text = redactPattern(
      text,
      API_SECRET_REGEX,
      'API_SECRET',
      counters,
      enterpriseTokenMap,
      entries
    );
  }

  if (config.redactInternalUrls) {
    text = redactPattern(
      text,
      INTERNAL_URL_REGEX,
      'INTERNAL_URL',
      counters,
      enterpriseTokenMap,
      entries
    );
  }

  if (config.redactPricingTerms) {
    text = redactPattern(
      text,
      PRICING_REGEX,
      'PRICING',
      counters,
      enterpriseTokenMap,
      entries
    );
  }

  const cleanedCodenames = config.projectCodenames
    .map((c) => c.trim())
    .filter((c) => c.length >= 2)
    .sort((a, b) => b.length - a.length);

  if (cleanedCodenames.length > 0) {
    const codenameRegex = new RegExp(
      `\\b(?:${cleanedCodenames.map(escapeRegex).join('|')})\\b`,
      'gi'
    );
    text = redactPattern(
      text,
      codenameRegex,
      'CODENAME',
      counters,
      enterpriseTokenMap,
      entries
    );
  }

  const payloadObject = {
    retention_mode: retentionMode,
    raw_text: text,
  };

  const encoder = new TextEncoder();
  return {
    originalBytes: encoder.encode(rawText).length,
    maskedBytes: encoder.encode(text).length,
    totalRedactions: entries.length,
    piiShield: piiResult,
    enterpriseTokenMap,
    redactedText: text,
    entries,
    payloadJson: JSON.stringify(payloadObject, null, 2),
    retentionMode,
  };
}
