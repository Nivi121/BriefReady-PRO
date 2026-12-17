import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  FileText,
  GitCompare,
  HelpCircle,
  ListChecks,
  Loader2,
  MessageSquareMore,
  Pencil,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  DIMENSIONS,
  UNRESOLVED_SENTINEL,
  type AnalyzeResponse,
  type BriefField,
  type ChecklistItem,
  type DimensionCategory,
  type VersionDiff,
} from '../types';
import { formatForChannel, type CopyChannel } from '../utils/copyFormats';
import type { PiiShieldResult } from '../utils/piiShield';
import { JudgeAuditDrawer } from './JudgeAuditDrawer';

const SAMPLE_CLIENT_REPLY =
  'We need user login and a contact form, budget is $3,500, we will provide all copy and images, launch on May 15, 2027, and pass mobile QA.';

interface ActionOutputPaneProps {
  analysis: AnalyzeResponse | null;
  shieldResult: PiiShieldResult | null;
  briefFields: Record<DimensionCategory, BriefField> | null;
  checklist: ChecklistItem[];
  liveReadinessIndex: number;
  briefVersion: number;
  versionDiff: VersionDiff | null;
  isMerging: boolean;
  onMergeReply: (replyText: string) => void;
  onUpdateBriefField: (category: DimensionCategory, newValue: string) => void;
  onUpdateChecklistItem: (id: string, newValue: string) => void;
}

export const ActionOutputPane: React.FC<ActionOutputPaneProps> = ({
  analysis,
  shieldResult,
  briefFields,
  checklist,
  liveReadinessIndex,
  briefVersion,
  versionDiff,
  isMerging,
  onMergeReply,
  onUpdateBriefField,
  onUpdateChecklistItem,
}) => {
  const [sectionView, setSectionView] = useState<'questions' | 'brief' | 'merge'>('questions');
  const [replyText, setReplyText] = useState('');
  const [editingField, setEditingField] = useState<DimensionCategory | null>(null);
  const [draftFieldValue, setDraftFieldValue] = useState('');
  const [editingCheckId, setEditingCheckId] = useState<string | null>(null);
  const [draftCheckValue, setDraftCheckValue] = useState('');
  const [copyChannel, setCopyChannel] = useState<CopyChannel>('whatsapp');
  const [copiedChannel, setCopiedChannel] = useState<CopyChannel | null>(null);

  useEffect(() => {
    setEditingField(null);
    setEditingCheckId(null);
    if (briefVersion === 1 && !versionDiff) {
      setReplyText('');
    }
  }, [analysis?.raw_text, briefVersion, versionDiff]);

  const handleCopy = async (channel: CopyChannel) => {
    if (!analysis || !briefFields) return;
    setCopyChannel(channel);
    const formatted = formatForChannel(channel, {
      readinessIndex: liveReadinessIndex,
      briefFields,
      checklist,
      questions: analysis.questions,
      contradictions: analysis.contradictions,
    });
    try {
      await navigator.clipboard.writeText(formatted);
    } catch {
      // ignore clipboard restrictions
    }
    setCopiedChannel(channel);
    setTimeout(() => setCopiedChannel(null), 2000);
  };

  const formattedPreview =
    analysis && briefFields
      ? formatForChannel(copyChannel, {
          readinessIndex: liveReadinessIndex,
          briefFields,
          checklist,
          questions: analysis.questions,
          contradictions: analysis.contradictions,
        })
      : '';

  return (
    <section
      aria-label="Draft Brief, Questions and Audit Panel"
      className="flex h-full flex-col rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden"
    >
      {/* Always-Visible Judge Mode Telemetry at Top of Panel 3 */}
      <JudgeAuditDrawer analysis={analysis} shieldResult={shieldResult} />

      {!analysis || !briefFields ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
          <div className="rounded-full bg-slate-100 p-3 text-slate-600 mb-2.5">
            <ListChecks className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="text-sm font-bold text-slate-900">
            Editable Brief &amp; Client Questions
          </h2>
          <p className="mt-1 max-w-xs text-xs text-slate-500">
            Run any preset or client message to generate the strictly grounded brief, deliverables checklist, and 1-click channel questions side-by-side.
          </p>
        </div>
      ) : (
        <>
          {/* Compact View Switcher Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              {sectionView === 'questions'
                ? 'Export & Questions'
                : sectionView === 'merge'
                  ? `Reply Loop (v${briefVersion})`
                  : 'Editable Brief'}
            </span>
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[10px] font-semibold">
              {(
                [
                  { id: 'questions', label: `Copy & Qs (${analysis.questions.length})` },
                  { id: 'merge', label: `Reply → v${briefVersion + 1}` },
                  { id: 'brief', label: 'Brief' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSectionView(tab.id)}
                  className={`rounded-md px-2 py-0.5 transition ${
                    sectionView === tab.id
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-4 min-h-0">
            {/* Version Diff Banner when upgraded to v2+ */}
            {versionDiff && (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-2.5 text-xs">
                <div className="flex items-center justify-between gap-2 font-bold text-indigo-950">
                  <span className="inline-flex items-center gap-1">
                    <GitCompare className="h-3.5 w-3.5 text-indigo-700" aria-hidden="true" />
                    Merged v{versionDiff.from_version} → v{versionDiff.to_version}
                  </span>
                  <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-emerald-800 border border-emerald-200">
                    {versionDiff.readiness_delta >= 0 ? '+' : ''}
                    {versionDiff.readiness_delta}% Readiness · {versionDiff.resolved_count} Resolved
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {versionDiff.field_changes
                    .filter((fc) => fc.change_type !== 'unchanged')
                    .map((fc) => (
                      <span
                        key={fc.category}
                        className="rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-indigo-900 border border-indigo-200"
                        title={fc.trigger_quote ? `Grounded quote: "${fc.trigger_quote}"` : fc.reason}
                      >
                        {fc.category}: {fc.change_type}
                      </span>
                    ))}
                </div>
              </div>
            )}

            {/* Primary Top View: 1-Click Channel Copy + Prioritized Client Questions */}
            {sectionView === 'questions' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 rounded-lg border border-indigo-200 bg-indigo-50/50 px-2.5 py-1.5 text-[11px]">
                  <span className="text-indigo-950 font-medium">
                    Got client answers? Merge to v{briefVersion + 1}.
                  </span>
                  <button
                    type="button"
                    onClick={() => setSectionView('merge')}
                    className="rounded bg-indigo-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-indigo-700"
                  >
                    Paste Client Reply
                  </button>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                        1-Click Copy
                      </span>
                      {copiedChannel && (
                        <span
                          role="status"
                          aria-live="polite"
                          className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-900 border border-emerald-300"
                        >
                          <Check className="h-2.5 w-2.5" aria-hidden="true" />
                          Copied to clipboard!
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {(
                        [
                          { id: 'whatsapp', label: 'WhatsApp' },
                          { id: 'email', label: 'Email' },
                          { id: 'markdown', label: 'Markdown' },
                        ] as const
                      ).map((ch) => (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => handleCopy(ch.id)}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold transition ${
                            copiedChannel === ch.id
                              ? 'border-emerald-400 bg-emerald-600 text-white'
                              : copyChannel === ch.id
                                ? 'border-indigo-400 bg-indigo-600 text-white'
                                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {copiedChannel === ch.id ? (
                            <>
                              <Check className="h-3 w-3" aria-hidden="true" />
                              Copied!
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" aria-hidden="true" />
                              {ch.label}
                            </>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                  <pre className="max-h-44 overflow-y-auto rounded border border-slate-200 bg-white p-2 font-mono text-[10px] leading-relaxed text-slate-800 whitespace-pre-wrap">
                    {formattedPreview}
                  </pre>
                </div>

                <div>
                  <h3 className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-800">
                    <MessageSquareMore
                      className="h-3.5 w-3.5 text-indigo-600"
                      aria-hidden="true"
                    />
                    Client Questions ({analysis.questions.length})
                  </h3>
                  <div className="space-y-1.5">
                    {analysis.questions.map((q, idx) => {
                      const badgeStyle =
                        q.priority === 'High'
                          ? 'bg-rose-100 text-rose-900 border-rose-300'
                          : q.priority === 'Medium'
                            ? 'bg-amber-100 text-amber-900 border-amber-300'
                            : 'bg-slate-100 text-slate-800 border-slate-300';
                      return (
                        <div
                          key={q.id}
                          className="rounded-lg border border-slate-200 bg-slate-50/50 p-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-bold ${badgeStyle}`}
                            >
                              {q.priority} Priority
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              #{idx + 1}
                            </span>
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-slate-900">
                            {q.question}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* Multi-Turn Client Reply Merge View (v1 -> v2) */}
            {sectionView === 'merge' && (
              <div className="space-y-3">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label
                      htmlFor="client-reply-input"
                      className="text-xs font-bold text-slate-800"
                    >
                      Paste Client Follow-Up Reply (v{briefVersion} → v{briefVersion + 1})
                    </label>
                    <button
                      type="button"
                      onClick={() => setReplyText(SAMPLE_CLIENT_REPLY)}
                      className="rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-800 hover:bg-indigo-100"
                    >
                      Fill Sample Reply
                    </button>
                  </div>
                  <textarea
                    id="client-reply-input"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Paste the client's answers to your clarifying questions. Only verified claims in their reply will resolve 'To be confirmed' fields..."
                    className="w-full min-h-[110px] rounded-md border border-slate-300 bg-white p-2.5 text-xs leading-relaxed text-slate-900 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-[10px] text-slate-600">
                      Zero-hallucination merge: unverified claims are blocked.
                    </span>
                    <button
                      type="button"
                      disabled={isMerging || !replyText.trim()}
                      onClick={() => {
                        if (!replyText.trim()) return;
                        onMergeReply(replyText);
                        setReplyText('');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      {isMerging ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          Merging...
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          Merge into v{briefVersion + 1}
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {versionDiff && (
                  <div className="rounded-lg border border-slate-200 bg-white p-3">
                    <h4 className="text-xs font-bold text-slate-800 mb-2">
                      Version Diff (v{versionDiff.from_version} → v{versionDiff.to_version})
                    </h4>
                    <div className="space-y-1.5">
                      {versionDiff.field_changes.map((fc) => (
                        <div
                          key={fc.category}
                          className="rounded border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-[11px]"
                        >
                          <div className="flex items-center justify-between gap-2 font-semibold text-slate-800">
                            <span>{fc.category}</span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                fc.change_type === 'resolved'
                                  ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                                  : fc.change_type === 'amended'
                                    ? 'bg-indigo-100 text-indigo-900 border border-indigo-300'
                                    : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {fc.change_type}
                            </span>
                          </div>
                          {fc.change_type !== 'unchanged' && (
                            <div className="mt-1 text-[10px] text-slate-700">
                              <span className="line-through text-slate-500">
                                {fc.previous_value}
                              </span>{' '}
                              → <strong className="text-slate-900">{fc.new_value}</strong>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Inline Editable 6-Dimension Brief + Checklist */}
            {sectionView === 'brief' && (
              <>
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <h3 className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-800">
                      <FileText className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                      Editable Draft Brief (6 Dimensions)
                    </h3>
                    <span className="text-[10px] text-slate-500">
                      Click pill to edit live
                    </span>
                  </div>

                  <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                    {DIMENSIONS.map((dim) => {
                      const field = briefFields[dim];
                      const isEditing = editingField === dim;
                      const isUnresolved =
                        field.value.trim().toLowerCase() ===
                          UNRESOLVED_SENTINEL.toLowerCase() ||
                        field.value.trim().length === 0;

                      return (
                        <div key={dim} className="px-3 py-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-slate-700">
                              {dim}
                            </span>
                            {!isEditing && (
                              <div className="flex items-center gap-1">
                                {!isUnresolved && field.confirmed_item_ids.length === 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onUpdateBriefField(dim, UNRESOLVED_SENTINEL)
                                    }
                                    className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-medium text-slate-500 hover:bg-slate-100"
                                    title="Reset to To be confirmed"
                                  >
                                    <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
                                    Reset
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingField(dim);
                                    setDraftFieldValue(isUnresolved ? '' : field.value);
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
                                >
                                  <Pencil className="h-2.5 w-2.5" aria-hidden="true" />
                                  Edit
                                </button>
                              </div>
                            )}
                          </div>

                          {isEditing ? (
                            <div className="mt-1.5 flex gap-1.5">
                              <input
                                type="text"
                                autoFocus
                                value={draftFieldValue}
                                onChange={(e) => setDraftFieldValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    onUpdateBriefField(
                                      dim,
                                      draftFieldValue.trim() || UNRESOLVED_SENTINEL
                                    );
                                    setEditingField(null);
                                  } else if (e.key === 'Escape') {
                                    setEditingField(null);
                                  }
                                }}
                                placeholder={`Enter confirmed ${dim.toLowerCase()}...`}
                                className="flex-1 rounded border border-indigo-400 px-2 py-1 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  onUpdateBriefField(
                                    dim,
                                    draftFieldValue.trim() || UNRESOLVED_SENTINEL
                                  );
                                  setEditingField(null);
                                }}
                                className="rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingField(null)}
                                className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="mt-1">
                              {isUnresolved ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingField(dim);
                                    setDraftFieldValue('');
                                  }}
                                  className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                                >
                                  <HelpCircle
                                    className="h-3 w-3 text-amber-700"
                                    aria-hidden="true"
                                  />
                                  {UNRESOLVED_SENTINEL}
                                </button>
                              ) : (
                                <p className="text-xs text-slate-900 font-medium">
                                  {field.value}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Deliverables Checklist */}
                <div>
                  <h3 className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-800">
                    <ListChecks className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                    Deliverables Checklist
                  </h3>
                  <div className="space-y-1.5">
                    {checklist.map((item) => {
                      const isEditing = editingCheckId === item.id;
                      const isUnresolved =
                        !item.confirmed ||
                        item.value.trim().toLowerCase() ===
                          UNRESOLVED_SENTINEL.toLowerCase();

                      return (
                        <div
                          key={item.id}
                          className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 ${
                            isUnresolved
                              ? 'border-amber-200 bg-amber-50/40'
                              : 'border-emerald-200 bg-emerald-50/40'
                          }`}
                        >
                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            {isUnresolved ? (
                              <HelpCircle
                                className="h-3.5 w-3.5 text-amber-700 shrink-0"
                                aria-hidden="true"
                              />
                            ) : (
                              <CheckCircle2
                                className="h-3.5 w-3.5 text-emerald-700 shrink-0"
                                aria-hidden="true"
                              />
                            )}
                            {isEditing ? (
                              <div className="flex flex-1 gap-1.5">
                                <input
                                  type="text"
                                  autoFocus
                                  value={draftCheckValue}
                                  onChange={(e) => setDraftCheckValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      onUpdateChecklistItem(
                                        item.id,
                                        draftCheckValue.trim() || UNRESOLVED_SENTINEL
                                      );
                                      setEditingCheckId(null);
                                    } else if (e.key === 'Escape') {
                                      setEditingCheckId(null);
                                    }
                                  }}
                                  className="flex-1 rounded border border-indigo-400 px-2 py-0.5 text-xs"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    onUpdateChecklistItem(
                                      item.id,
                                      draftCheckValue.trim() || UNRESOLVED_SENTINEL
                                    );
                                    setEditingCheckId(null);
                                  }}
                                  className="rounded bg-indigo-600 px-2 py-0.5 text-[11px] font-semibold text-white"
                                >
                                  Save
                                </button>
                              </div>
                            ) : (
                              <div className="text-xs truncate">
                                <span className="font-bold text-slate-800">
                                  {item.label}:{' '}
                                </span>
                                {isUnresolved ? (
                                  <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                                    {UNRESOLVED_SENTINEL}
                                  </span>
                                ) : (
                                  <span className="text-slate-800">{item.value}</span>
                                )}
                              </div>
                            )}
                          </div>
                          {!isEditing && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCheckId(item.id);
                                setDraftCheckValue(isUnresolved ? '' : item.value);
                              }}
                              className="shrink-0 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-50"
                            >
                              Edit
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
};
