import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Clock,
  Cpu,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { AnalyzeResponse } from '../types';
import type { PiiShieldResult } from '../utils/piiShield';

interface JudgeAuditDrawerProps {
  analysis: AnalyzeResponse | null;
  shieldResult: PiiShieldResult | null;
}

export const JudgeAuditDrawer: React.FC<JudgeAuditDrawerProps> = ({
  analysis,
  shieldResult,
}) => {
  const [showOffsetProof, setShowOffsetProof] = useState(false);
  const toggleBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!showOffsetProof) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowOffsetProof(false);
        toggleBtnRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showOffsetProof]);

  const telemetry = analysis?.telemetry;

  return (
    <div className="border-b border-slate-200 bg-slate-900 text-slate-100">
      <div className="px-3.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-indigo-500/20 px-2 py-0.5 text-[11px] font-bold text-indigo-200 border border-indigo-400/40">
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            Judge Mode · Verification Audit
          </span>

          {telemetry && (
            <button
              ref={toggleBtnRef}
              type="button"
              onClick={() => setShowOffsetProof((prev) => !prev)}
              aria-expanded={showOffsetProof}
              aria-controls="judge-offset-proof-table"
              className="inline-flex items-center gap-1 rounded border border-slate-600 bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-100 hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-400"
            >
              {showOffsetProof ? 'Hide Offsets (Esc)' : 'Inspect Offsets'}
              {showOffsetProof ? (
                <ChevronUp className="h-3 w-3" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3 w-3" aria-hidden="true" />
              )}
            </button>
          )}
        </div>

        {telemetry && analysis ? (
          <div className="mt-2.5 space-y-2">
            <div className="grid grid-cols-4 gap-1.5 font-mono text-[11px]">
              <div className="rounded bg-slate-800/90 px-2 py-1.5 border border-slate-700">
                <div className="text-[10px] text-slate-300">Grounding</div>
                <div className="font-bold text-emerald-300 flex items-center gap-1">
                  <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {telemetry.grounding_rate.toFixed(0)}%
                </div>
              </div>
              <div className="rounded bg-slate-800/90 px-2 py-1.5 border border-slate-700">
                <div className="text-[10px] text-slate-300">Verified</div>
                <div className="font-bold text-white">{telemetry.quotes_verified}</div>
              </div>
              <div className="rounded bg-slate-800/90 px-2 py-1.5 border border-slate-700">
                <div className="text-[10px] text-slate-300">Blocked</div>
                <div
                  className={`font-bold ${
                    telemetry.hallucinations_blocked > 0
                      ? 'text-amber-300'
                      : 'text-emerald-300'
                  }`}
                >
                  {telemetry.hallucinations_blocked}
                </div>
              </div>
              <div className="rounded bg-slate-800/90 px-2 py-1.5 border border-slate-700">
                <div className="text-[10px] text-slate-300">Latency</div>
                <div className="font-bold text-indigo-200 flex items-center gap-1">
                  <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {telemetry.latency_ms}ms
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-200">
              <span className="inline-flex items-center gap-1">
                <Cpu className="h-3 w-3 text-indigo-300" aria-hidden="true" />
                <span className="font-mono">
                  {analysis.mode === 'gemini'
                    ? 'gemini_live (gemini-2.5-flash)'
                    : analysis.mode === 'offline_fallback'
                      ? 'offline_fallback (deterministic)'
                      : analysis.mode === 'static_client_fallback'
                        ? 'offline_fallback (static browser)'
                        : 'empty_input (0% baseline)'}
                </span>
              </span>
              <span className="inline-flex items-center gap-1">
                {shieldResult?.enabled ? (
                  <ShieldCheck className="h-3 w-3 text-emerald-300" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="h-3 w-3 text-amber-300" aria-hidden="true" />
                )}
                PII:{' '}
                {shieldResult?.enabled
                  ? `${shieldResult.entries.length} masked`
                  : 'OFF'}
              </span>
            </div>
          </div>
        ) : (
          <p className="mt-1.5 text-[11px] text-slate-300">
            Live telemetry (<span className="font-mono">grounding_rate</span>,{' '}
            <span className="font-mono">hallucinations_blocked</span>,{' '}
            <span className="font-mono">latency_ms</span>) updates on analysis.
          </p>
        )}
      </div>

      {showOffsetProof && analysis && (
        <div
          id="judge-offset-proof-table"
          className="border-t border-slate-800 bg-slate-950/70 px-3.5 py-2.5"
        >
          <div className="max-h-32 overflow-y-auto rounded border border-slate-700 bg-slate-900">
            <table className="w-full text-left font-mono text-[10px]">
              <thead className="border-b border-slate-800 text-slate-300">
                <tr>
                  <th className="px-2 py-1">Bucket</th>
                  <th className="px-2 py-1">Offsets</th>
                  <th className="px-2 py-1">Verified Phrase</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {analysis.confirmed.map((c) => (
                  <tr key={c.id}>
                    <td className="px-2 py-1 text-emerald-300">CONFIRMED</td>
                    <td className="px-2 py-1 text-slate-300">
                      [{c.start_idx}:{c.end_idx}]
                    </td>
                    <td className="px-2 py-1 text-slate-100 truncate max-w-[160px]">
                      &ldquo;{c.source_quote}&rdquo;
                    </td>
                  </tr>
                ))}
                {analysis.unclear.map((u) => (
                  <tr key={u.id}>
                    <td className="px-2 py-1 text-amber-300">UNCLEAR</td>
                    <td className="px-2 py-1 text-slate-300">
                      [{u.start_idx}:{u.end_idx}]
                    </td>
                    <td className="px-2 py-1 text-slate-100 truncate max-w-[160px]">
                      &ldquo;{u.source_quote}&rdquo;
                    </td>
                  </tr>
                ))}
                {analysis.confirmed.length === 0 && analysis.unclear.length === 0 && (
                  <tr>
                    <td colSpan={3} className="px-2 py-1.5 text-slate-300">
                      0 quote claims extracted.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
