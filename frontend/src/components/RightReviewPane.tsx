import React, { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  HelpCircle,
  ShieldAlert,
} from 'lucide-react';
import {
  DIMENSIONS,
  UNRESOLVED_SENTINEL,
  type AnalyzeResponse,
  type BriefField,
  type DimensionCategory,
  type DomainProfile,
} from '../types';
import { BUILTIN_PROFILES } from '../utils/readiness';

interface RightReviewPaneProps {
  analysis: AnalyzeResponse | null;
  briefFields: Record<DimensionCategory, BriefField> | null;
  liveReadinessIndex: number;
  briefVersion: number;
  selectedProfile: DomainProfile;
  onChangeProfile: (profileId: string) => void;
  readyForEstimate: boolean;
  blockingDimensions: DimensionCategory[];
  activeCardId: string | null;
  onSelectCitation: (cardId: string) => void;
}

export const RightReviewPane: React.FC<RightReviewPaneProps> = ({
  analysis,
  briefFields,
  liveReadinessIndex,
  briefVersion,
  selectedProfile,
  onChangeProfile,
  readyForEstimate,
  blockingDimensions,
  activeCardId,
  onSelectCitation,
}) => {
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    cardRefs.current = {};
  }, [analysis]);

  useEffect(() => {
    if (!activeCardId) return;
    const el = cardRefs.current[activeCardId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeCardId]);

  if (!analysis || !briefFields) {
    return (
      <section
        aria-label="3-Bucket Audit and Readiness Workspace"
        className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center"
      >
        <div className="rounded-full bg-indigo-50 p-3 text-indigo-600 mb-3">
          <ClipboardCheck className="h-6 w-6" aria-hidden="true" />
        </div>
        <h2 className="text-sm font-bold text-slate-900">
          3-Bucket Audit &amp; Readiness Score
        </h2>
        <p className="mt-1 max-w-xs text-xs text-slate-600">
          Confirmed claims, unclear subjective terms, missing dimensions, and Scope Conflict Alerts appear here immediately.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-2 text-left w-full max-w-xs">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
            <div className="text-xs font-semibold text-emerald-800 flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Confirmed
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Mathematically grounded verbatim quotes only.
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
            <div className="text-xs font-semibold text-amber-800 flex items-center gap-1">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              Unclear
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Flags subjective words like &ldquo;modern&rdquo; or &ldquo;ASAP&rdquo;.
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
            <div className="text-xs font-semibold text-slate-800 flex items-center gap-1">
              <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Missing
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Forces unstated fields to &ldquo;To be confirmed&rdquo;.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const readinessTone =
    liveReadinessIndex >= 75
      ? {
          bar: 'bg-emerald-600',
          badge: 'bg-emerald-100 text-emerald-900 border-emerald-300',
          label: 'Ready for Scoping',
        }
      : liveReadinessIndex >= 40
        ? {
            bar: 'bg-amber-500',
            badge: 'bg-amber-100 text-amber-900 border-amber-300',
            label: 'Needs Clarification',
          }
        : {
            bar: 'bg-rose-600',
            badge: 'bg-rose-100 text-rose-900 border-rose-300',
            label: 'High Ambiguity',
          };

  return (
    <section
      aria-label="3-Bucket Audit and Readiness Workspace"
      className="flex h-full flex-col rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden"
    >
      {/* Top: Brief Readiness Index Meter + Domain Profile */}
      <div
        className="border-b border-slate-200 bg-slate-50 px-3.5 py-3 transition-colors duration-300"
        aria-live="polite"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                Brief Readiness Index
              </span>
              <span className="rounded bg-indigo-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-indigo-900 border border-indigo-200">
                v{briefVersion}
              </span>
            </div>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="text-xl font-extrabold tracking-tight text-slate-900 tabular-nums transition-all duration-300">
                {liveReadinessIndex}%
              </span>
              <span
                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                  readyForEstimate
                    ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                    : readinessTone.badge
                }`}
              >
                {readyForEstimate ? 'Ready for Estimate' : readinessTone.label}
              </span>
            </div>
          </div>

          <div className="flex flex-col items-end gap-1">
            <label htmlFor="domain-profile-select" className="sr-only">
              Domain Profile
            </label>
            <select
              id="domain-profile-select"
              value={selectedProfile.id}
              onChange={(e) => onChangeProfile(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              {BUILTIN_PROFILES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <span className="text-[10px] text-slate-600">
              Gate: ≥{selectedProfile.ready_for_estimate_threshold}%
              {blockingDimensions.length > 0
                ? ` · ${blockingDimensions.length} required missing`
                : ' · All required set'}
            </span>
          </div>
        </div>

        <div
          className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200"
          role="progressbar"
          aria-valuenow={liveReadinessIndex}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Brief Readiness Index"
        >
          <div
            className={`h-full transition-all duration-300 ${readinessTone.bar}`}
            style={{ width: `${liveReadinessIndex}%` }}
          />
        </div>

        <div className="mt-2 flex flex-wrap gap-1">
          {DIMENSIONS.map((dim) => {
            const field = briefFields[dim];
            const confirmed =
              field.value.trim().toLowerCase() !== UNRESOLVED_SENTINEL.toLowerCase() &&
              field.value.trim().length > 0;
            return (
              <span
                key={dim}
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                  confirmed
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                {confirmed ? (
                  <CheckCircle2 className="h-2.5 w-2.5 text-emerald-700" aria-hidden="true" />
                ) : (
                  <HelpCircle className="h-2.5 w-2.5 text-slate-400" aria-hidden="true" />
                )}
                {dim}
              </span>
            );
          })}
        </div>
      </div>

      {/* Scope Conflict Alert Banner */}
      {analysis.contradictions.length > 0 && (
        <div
          role="alert"
          className="border-b border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-950"
        >
          <div className="flex items-start gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0 text-rose-700 mt-0.5" aria-hidden="true" />
            <div className="flex-1 space-y-1.5">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-rose-900">
                Scope Conflict Alert ({analysis.contradictions.length})
              </h3>
              <div className="max-h-32 overflow-y-auto space-y-1.5">
                {analysis.contradictions.map((conflict) => (
                  <button
                    key={conflict.id}
                    type="button"
                    ref={(el) => {
                      cardRefs.current[conflict.id] = el;
                    }}
                    onClick={() => onSelectCitation(conflict.id)}
                    className={`w-full text-left rounded border bg-white/95 p-2 text-[11px] transition focus:outline-none focus:ring-2 focus:ring-rose-500 ${
                      activeCardId === conflict.id
                        ? 'border-rose-600 ring-2 ring-rose-400'
                        : 'border-rose-200 hover:border-rose-400'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-semibold text-rose-900">
                      <span className="inline-flex items-center gap-1">
                        <ShieldAlert className="h-3 w-3 text-rose-700 shrink-0" aria-hidden="true" />
                        Conflict · {conflict.title}
                      </span>
                      <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-rose-900 border border-rose-300 shrink-0">
                        {conflict.severity}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-700">{conflict.reason}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px]">
                      <span className="rounded bg-rose-100 px-1 py-0.5 font-mono text-rose-900">
                        &ldquo;{conflict.quote_a}&rdquo;
                      </span>
                      <span className="text-slate-600 font-semibold">vs.</span>
                      <span className="rounded bg-rose-100 px-1 py-0.5 font-mono text-rose-900">
                        &ldquo;{conflict.quote_b}&rdquo;
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3-Bucket Review Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4 min-h-0">
        {/* Bucket 1: Confirmed */}
        <div>
          <h3 className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-900">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
            Confirmed ({analysis.confirmed.length})
          </h3>
          {analysis.confirmed.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-600">
              No concrete, unambiguous requirements confirmed verbatim.
            </div>
          ) : (
            <div className="space-y-1.5">
              {analysis.confirmed.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  ref={(el) => {
                    cardRefs.current[item.id] = el;
                  }}
                  onClick={() => onSelectCitation(item.id)}
                  className={`w-full text-left rounded-lg border p-2.5 transition ${
                    activeCardId === item.id
                      ? 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-400'
                      : 'border-emerald-200 bg-emerald-50/40 hover:bg-emerald-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-900 border border-emerald-300">
                      <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                      Confirmed · {item.category}
                    </span>
                    <span className="font-mono text-[10px] text-emerald-800">
                      [{item.start_idx}:{item.end_idx}]
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-semibold text-slate-900">
                    {item.label}: <span className="font-normal">{item.value}</span>
                  </div>
                  <div className="mt-1 rounded bg-white/90 px-2 py-0.5 text-[11px] text-emerald-950 border border-emerald-200 font-mono">
                    &ldquo;{item.source_quote}&rdquo;
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Bucket 2: Unclear */}
        <div>
          <h3 className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-900">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
            Unclear ({analysis.unclear.length})
          </h3>
          {analysis.unclear.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-600">
              No vague or subjective terms detected.
            </div>
          ) : (
            <div className="space-y-1.5">
              {analysis.unclear.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  ref={(el) => {
                    cardRefs.current[item.id] = el;
                  }}
                  onClick={() => onSelectCitation(item.id)}
                  className={`w-full text-left rounded-lg border p-2.5 transition ${
                    activeCardId === item.id
                      ? 'border-amber-600 bg-amber-50 ring-2 ring-amber-400'
                      : 'border-amber-200 bg-amber-50/40 hover:bg-amber-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900 border border-amber-300">
                      <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
                      Unclear · {item.category}
                    </span>
                    <span className="font-mono text-[10px] text-amber-800">
                      [{item.start_idx}:{item.end_idx}]
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-semibold text-slate-900">
                    Term: &ldquo;{item.term}&rdquo;
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-700">{item.reason}</p>
                  <div className="mt-1 rounded bg-white/90 px-2 py-0.5 text-[11px] text-amber-950 border border-amber-200 font-mono">
                    &ldquo;{item.source_quote}&rdquo;
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Bucket 3: Missing */}
        <div>
          <h3 className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-800">
            <HelpCircle className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
            Missing ({analysis.missing.length})
          </h3>
          <div className="space-y-1.5">
            {analysis.missing.map((item) => (
              <div
                key={item.id}
                className="rounded-lg border border-slate-200 bg-slate-50 p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-800">
                    <HelpCircle className="h-2.5 w-2.5" aria-hidden="true" />
                    Missing · {item.category}
                  </span>
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 border border-amber-300">
                    {UNRESOLVED_SENTINEL}
                  </span>
                </div>
                <div className="mt-1 text-xs font-semibold text-slate-900">
                  {item.label}
                </div>
                <p className="mt-0.5 text-[11px] text-slate-600">{item.impact}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
