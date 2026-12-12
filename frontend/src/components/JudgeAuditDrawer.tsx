import React, { useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  ShieldAlert,
  Cpu,
  Clock,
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
  const [isOpen, setIsOpen] = useState(false);

  const telemetry = analysis?.telemetry;

  return (
    <footer className="mt-5 rounded-xl border border-slate-200 bg-slate-900 text-slate-100 shadow-sm overflow-hidden">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-800/70 transition"
      >
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-indigo-500/20 px-2 py-1 text-xs font-bold text-indigo-300 border border-indigo-400/30">
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            Judge Mode · Verification Audit
          </span>

          {telemetry ? (
            <div className="flex flex-wrap items-center gap-4 text-xs font-mono">
              <span className="inline-flex items-center gap-1 text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                grounding_rate: <strong>{telemetry.grounding_rate.toFixed(0)}%</strong>
              </span>
              <span className="text-slate-300">
                quotes_verified: <strong className="text-white">{telemetry.quotes_verified}</strong>
              </span>
              <span
                className={
                  telemetry.hallucinations_blocked > 0
                    ? 'text-amber-300'
                    : 'text-slate-300'
                }
              >
                hallucinations_blocked:{' '}
                <strong className="text-white">{telemetry.hallucinations_blocked}</strong>
              </span>
              <span className="inline-flex items-center gap-1 text-slate-300">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                latency_ms: <strong className="text-white">{telemetry.latency_ms} ms</strong>
              </span>
            </div>
          ) : (
            <span className="text-xs text-slate-400">
              Run an analysis to inspect Stage 1–4 verification telemetry.
            </span>
          )}
        </div>

        <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-300">
          {isOpen ? 'Hide Audit' : 'Inspect Audit'}
          {isOpen ? (
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronUp className="h-4 w-4" aria-hidden="true" />
          )}
        </span>
      </button>

      {isOpen && (
        <div className="border-t border-slate-800 bg-slate-950/60 px-4 py-4 space-y-4 text-xs">
          {!analysis || !telemetry ? (
            <p className="text-slate-400">
              No telemetry recorded yet. Submit a request or click a Stress-Test Preset above.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg border border-slate-800 bg-slate-900 p-3">
                  <div className="text-[11px] text-slate-400">Quotes Verified</div>
                  <div className="mt-1 font-mono text-lg font-bold text-emerald-400">
                    {telemetry.quotes_verified}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-900 p-3">
                  <div className="text-[11px] text-slate-400">Hallucinations Blocked</div>
                  <div className="mt-1 font-mono text-lg font-bold text-amber-400">
                    {telemetry.hallucinations_blocked}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-900 p-3">
                  <div className="text-[11px] text-slate-400">Grounding Rate</div>
                  <div className="mt-1 font-mono text-lg font-bold text-emerald-400">
                    {telemetry.grounding_rate.toFixed(1)}%
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-900 p-3">
                  <div className="text-[11px] text-slate-400">End-to-End Pipeline</div>
                  <div className="mt-1 font-mono text-lg font-bold text-indigo-300">
                    {telemetry.latency_ms} ms
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2">
                <div className="inline-flex items-center gap-2 text-slate-300">
                  <Cpu className="h-4 w-4 text-indigo-400" aria-hidden="true" />
                  <span>
                    Stage 2 Engine:{' '}
                    <strong className="font-mono text-white">
                      {analysis.mode === 'gemini'
                        ? 'gemini-2.5-flash (Structured Outputs)'
                        : analysis.mode === 'offline_fallback'
                          ? 'offline_fallback (Zero-Hallucination Deterministic)'
                          : 'empty_input (Short-Circuit)'}
                    </strong>
                  </span>
                </div>
                <div className="inline-flex items-center gap-2 text-slate-300">
                  {shieldResult?.enabled ? (
                    <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 text-amber-400" aria-hidden="true" />
                  )}
                  <span>
                    Stage 1 PII Shield:{' '}
                    <strong className="text-white">
                      {shieldResult?.enabled
                        ? `${shieldResult.entries.length} tokens masked locally`
                        : 'OFF'}
                    </strong>
                  </span>
                </div>
              </div>

              {/* Grounded Offset Table */}
              <div>
                <h4 className="mb-1.5 font-semibold text-slate-300">
                  Stage 3 Mathematical Quote Grounding Proof (start_idx : end_idx)
                </h4>
                <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-800 bg-slate-900">
                  <table className="w-full text-left font-mono text-[11px]">
                    <thead className="border-b border-slate-800 text-slate-400">
                      <tr>
                        <th className="px-3 py-1.5">Bucket</th>
                        <th className="px-3 py-1.5">Category</th>
                        <th className="px-3 py-1.5">Offsets</th>
                        <th className="px-3 py-1.5">Verified Verbatim Substring</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {analysis.confirmed.map((c) => (
                        <tr key={c.id}>
                          <td className="px-3 py-1.5 text-emerald-400">CONFIRMED</td>
                          <td className="px-3 py-1.5 text-slate-300">{c.category}</td>
                          <td className="px-3 py-1.5 text-slate-400">
                            [{c.start_idx}:{c.end_idx}]
                          </td>
                          <td className="px-3 py-1.5 text-slate-100">
                            &ldquo;{c.source_quote}&rdquo;
                          </td>
                        </tr>
                      ))}
                      {analysis.unclear.map((u) => (
                        <tr key={u.id}>
                          <td className="px-3 py-1.5 text-amber-400">UNCLEAR</td>
                          <td className="px-3 py-1.5 text-slate-300">{u.category}</td>
                          <td className="px-3 py-1.5 text-slate-400">
                            [{u.start_idx}:{u.end_idx}]
                          </td>
                          <td className="px-3 py-1.5 text-slate-100">
                            &ldquo;{u.source_quote}&rdquo;
                          </td>
                        </tr>
                      ))}
                      {analysis.confirmed.length === 0 && analysis.unclear.length === 0 && (
                        <tr>
                          <td colSpan={4} className="px-3 py-2 text-slate-500">
                            0 quote claims extracted — all dimensions safely unresolved.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </footer>
  );
};
