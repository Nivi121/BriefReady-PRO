import React, { useEffect, useMemo, useRef } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Lock,
  Pencil,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AnalyzeResponse, HighlightSpan } from '../types';
import type { PiiShieldResult } from '../utils/piiShield';
import { JUDGE_PRESETS, type StressTestPreset } from '../utils/presets';

const MAX_INPUT_CHARS = 50_000;

interface LeftSourcePaneProps {
  inputText: string;
  onChangeInput: (text: string) => void;
  privacyEnabled: boolean;
  onTogglePrivacy: () => void;
  shieldPreview: PiiShieldResult;
  analysis: AnalyzeResponse | null;
  isLocked: boolean;
  onUnlockEdit: () => void;
  onAnalyze: (overrideText?: string) => void;
  isLoading: boolean;
  emptyPrompt: string | null;
  activeHighlightId: string | null;
  onSelectSpan: (span: HighlightSpan) => void;
}

interface TextSegment {
  text: string;
  start: number;
  end: number;
  primarySpan: HighlightSpan | null;
  hasConflict: boolean;
}

function buildAnnotatedSegments(
  rawText: string,
  spans: HighlightSpan[],
  activeHighlightId: string | null
): TextSegment[] {
  if (!rawText) return [];
  if (spans.length === 0) {
    return [
      {
        text: rawText,
        start: 0,
        end: rawText.length,
        primarySpan: null,
        hasConflict: false,
      },
    ];
  }

  const points = new Set<number>([0, rawText.length]);
  for (const s of spans) {
    if (s.start_idx >= 0 && s.end_idx <= rawText.length && s.start_idx < s.end_idx) {
      points.add(s.start_idx);
      points.add(s.end_idx);
    }
  }

  const sorted = Array.from(points).sort((a, b) => a - b);
  const segments: TextSegment[] = [];

  for (let i = 0; i < sorted.length - 1; i++) {
    const start = sorted[i];
    const end = sorted[i + 1];
    if (start >= end) continue;

    const covering = spans.filter(
      (s) => s.start_idx <= start && s.end_idx >= end
    );

    let primary: HighlightSpan | null = null;
    if (covering.length > 0) {
      primary =
        covering.find((s) => s.targetCardId === activeHighlightId || s.id === activeHighlightId) ??
        covering.find((s) => s.kind === 'confirmed') ??
        covering.find((s) => s.kind === 'unclear') ??
        covering[0];
    }

    const hasConflict = covering.some((s) => s.kind === 'contradiction');

    segments.push({
      text: rawText.slice(start, end),
      start,
      end,
      primarySpan: primary,
      hasConflict,
    });
  }

  return segments;
}

export const LeftSourcePane: React.FC<LeftSourcePaneProps> = ({
  inputText,
  onChangeInput,
  privacyEnabled,
  onTogglePrivacy,
  shieldPreview,
  analysis,
  isLocked,
  onUnlockEdit,
  onAnalyze,
  isLoading,
  emptyPrompt,
  activeHighlightId,
  onSelectSpan,
}) => {
  const spanRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const isOversized = inputText.length > MAX_INPUT_CHARS;

  useEffect(() => {
    spanRefs.current = {};
  }, [analysis]);

  const allSpans = useMemo<HighlightSpan[]>(() => {
    if (!analysis) return [];
    const spans: HighlightSpan[] = [];

    for (const c of analysis.confirmed) {
      spans.push({
        id: `span-${c.id}`,
        kind: 'confirmed',
        start_idx: c.start_idx,
        end_idx: c.end_idx,
        label: `${c.category}: ${c.label}`,
        targetCardId: c.id,
        targetTab: 'confirmed',
      });
    }

    for (const u of analysis.unclear) {
      spans.push({
        id: `span-${u.id}`,
        kind: 'unclear',
        start_idx: u.start_idx,
        end_idx: u.end_idx,
        label: `Unclear (${u.category}): ${u.term}`,
        targetCardId: u.id,
        targetTab: 'unclear',
      });
    }

    for (const conflict of analysis.contradictions) {
      spans.push({
        id: `span-${conflict.id}-a`,
        kind: 'contradiction',
        start_idx: conflict.start_idx_a,
        end_idx: conflict.end_idx_a,
        label: `Conflict: ${conflict.title}`,
        targetCardId: conflict.id,
        targetTab: 'conflicts',
      });
      spans.push({
        id: `span-${conflict.id}-b`,
        kind: 'contradiction',
        start_idx: conflict.start_idx_b,
        end_idx: conflict.end_idx_b,
        label: `Conflict: ${conflict.title}`,
        targetCardId: conflict.id,
        targetTab: 'conflicts',
      });
    }

    return spans;
  }, [analysis]);

  const segments = useMemo(() => {
    if (!analysis || !isLocked) return [];
    return buildAnnotatedSegments(analysis.raw_text, allSpans, activeHighlightId);
  }, [analysis, isLocked, allSpans, activeHighlightId]);

  useEffect(() => {
    if (!activeHighlightId || !isLocked) return;
    const el = spanRefs.current[activeHighlightId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeHighlightId, isLocked]);

  const handlePresetClick = (preset: StressTestPreset) => {
    onChangeInput(preset.text);
    onAnalyze(preset.text);
  };

  return (
    <section
      aria-label="Client Request Source Pane"
      className="flex h-full flex-col rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden"
    >
      {/* Top Bar: Title + Privacy Shield Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
        <div className="flex items-center gap-2">
          {isLocked ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-800 px-2.5 py-0.5 text-xs font-semibold text-white">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Source Locked
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-800 border border-indigo-200">
              Client Request Input
            </span>
          )}
          <span
            className={`text-xs font-medium ${
              isOversized ? 'text-rose-700 font-semibold' : 'text-slate-600'
            }`}
          >
            {inputText.length.toLocaleString()} / {MAX_INPUT_CHARS.toLocaleString()} chars
          </span>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={privacyEnabled}
          onClick={onTogglePrivacy}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
            privacyEnabled
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
          }`}
        >
          {privacyEnabled ? (
            <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
          ) : (
            <ShieldOff className="h-4 w-4 text-slate-500" aria-hidden="true" />
          )}
          <span>Protect Client Privacy: {privacyEnabled ? 'ON' : 'OFF'}</span>
        </button>
      </div>

      {/* PII Shield Detection Strip */}
      {privacyEnabled && shieldPreview.entries.length > 0 && (
        <div className="border-b border-emerald-200 bg-emerald-50/70 px-4 py-2 text-xs text-emerald-900 flex flex-wrap items-center gap-2">
          <span className="font-semibold inline-flex items-center gap-1">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
            Local PII Shield active ({shieldPreview.entries.length} masked before API):
          </span>
          {shieldPreview.entries.map((e) => (
            <span
              key={e.token}
              className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-emerald-800 border border-emerald-200"
              title={`Masked locally as ${e.token}`}
            >
              {e.token}
            </span>
          ))}
        </div>
      )}

      {/* Judge Stress-Test Presets */}
      <div className="border-b border-slate-200 bg-white px-4 py-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
            Judge Stress-Test Presets
          </span>
          <span className="text-[11px] text-slate-600">One-click analyze</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {JUDGE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={isLoading}
              onClick={() => handlePresetClick(preset)}
              className="group flex flex-col items-start rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-left transition hover:border-indigo-300 hover:bg-indigo-50/50 disabled:opacity-50"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800 group-hover:text-indigo-900 truncate">
                  {preset.label}
                </span>
                <span className="shrink-0 whitespace-nowrap rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-600 border border-slate-200">
                  {preset.badge}
                </span>
              </div>
              <span className="mt-0.5 text-[11px] text-slate-500 line-clamp-1">
                {preset.description}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Main Content: Editable Textarea OR Locked Grounded Highlighter */}
      <div className="flex-1 p-3.5 flex flex-col min-h-0">
        {isLocked && analysis ? (
          <div className="flex flex-col flex-1">
            {/* WCAG AA Legend */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <div className="flex flex-wrap items-center gap-3 text-xs font-medium">
                <span className="inline-flex items-center gap-1 text-emerald-900">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                  Confirmed ({analysis.confirmed.length})
                </span>
                <span className="inline-flex items-center gap-1 text-amber-900">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
                  Unclear ({analysis.unclear.length})
                </span>
                {analysis.contradictions.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-rose-900">
                    <ShieldAlert className="h-3.5 w-3.5 text-rose-700" aria-hidden="true" />
                    Conflict ({analysis.contradictions.length})
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={onUnlockEdit}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Pencil className="h-3 w-3" aria-hidden="true" />
                Edit Request
              </button>
            </div>

            {/* Highlighted Transcript */}
            <div
              className="flex-1 rounded-lg border border-slate-200 bg-slate-50/40 p-3.5 font-sans text-sm leading-7 text-slate-800 whitespace-pre-wrap overflow-y-auto min-h-[200px]"
              aria-label="Annotated client request"
            >
              {analysis.raw_text.trim().length === 0 ? (
                <span className="italic text-slate-400">
                  (Empty request submitted — all 6 dimensions safely defaulted to &ldquo;To be confirmed&rdquo;.)
                </span>
              ) : (
                segments.map((seg, idx) => {
                  const span = seg.primarySpan;
                  if (!span) {
                    return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
                  }

                  const isActive =
                    activeHighlightId === span.targetCardId ||
                    activeHighlightId === span.id;

                  let styleClass = '';
                  if (span.kind === 'confirmed') {
                    styleClass =
                      'bg-emerald-100 text-emerald-950 border-b-2 border-emerald-600 hover:bg-emerald-200';
                  } else if (span.kind === 'unclear') {
                    styleClass =
                      'bg-amber-100 text-amber-950 border-b-2 border-amber-600 hover:bg-amber-200';
                  } else {
                    styleClass =
                      'bg-rose-100 text-rose-950 border-b-2 border-rose-600 hover:bg-rose-200';
                  }

                  if (seg.hasConflict && span.kind !== 'contradiction') {
                    styleClass += ' underline decoration-rose-600 decoration-wavy';
                  }
                  if (isActive) {
                    styleClass += ' ring-2 ring-indigo-600 ring-offset-1 highlight-pulse rounded-sm';
                  }

                  return (
                    <button
                      key={`${span.id}-${idx}`}
                      type="button"
                      ref={(el) => {
                        if (el && !spanRefs.current[span.targetCardId]) {
                          spanRefs.current[span.targetCardId] = el;
                        }
                      }}
                      onClick={() => onSelectSpan(span)}
                      title={`${span.label} — Click to inspect citation`}
                      className={`inline text-left font-medium px-0.5 rounded-sm transition ${styleClass}`}
                    >
                      {seg.text}
                    </button>
                  );
                })
              )}
            </div>
            <p className="mt-2 text-[11px] text-slate-500">
              Click any highlighted quote above to jump to its audit card, or click a card on the right to locate it here.
            </p>
          </div>
        ) : (
          <div className="flex flex-col flex-1">
            <label
              htmlFor="client-request-input"
              className="mb-1.5 text-xs font-semibold text-slate-700"
            >
              Paste unstructured client email, WhatsApp chat, or brief
            </label>
            <textarea
              id="client-request-input"
              value={inputText}
              onChange={(e) => onChangeInput(e.target.value)}
              placeholder='Paste any messy client request (e.g., "Build a modern website quickly")...'
              aria-invalid={isOversized}
              className={`flex-1 w-full min-h-[220px] rounded-lg border bg-white p-3.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 resize-y ${
                isOversized
                  ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20'
                  : 'border-slate-300 focus:border-indigo-500 focus:ring-indigo-500/20'
              }`}
            />

            {isOversized && (
              <div
                role="alert"
                className="mt-2 flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
                <span>
                  Input is {inputText.length.toLocaleString()} characters (max{' '}
                  {MAX_INPUT_CHARS.toLocaleString()}). Please shorten it before analyzing.
                </span>
              </div>
            )}

            {emptyPrompt && !isOversized && (
              <div
                role="status"
                aria-live="polite"
                className="mt-2 flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <span>{emptyPrompt}</span>
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onChangeInput('')}
                disabled={!inputText || isLoading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Clear
              </button>

              <button
                type="button"
                onClick={() => onAnalyze()}
                disabled={isLoading || isOversized}
                aria-busy={isLoading}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1 disabled:opacity-60"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Analyzing Pipeline...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    Analyze Request
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
