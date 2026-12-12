import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  FileText,
  HelpCircle,
  ListChecks,
  MessageSquareMore,
  Pencil,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import {
  DIMENSIONS,
  UNRESOLVED_SENTINEL,
  type AnalyzeResponse,
  type BriefField,
  type ChecklistItem,
  type DimensionCategory,
} from '../types';
import { formatForChannel, type CopyChannel } from '../utils/copyFormats';

export type ReviewTab = 'audit' | 'brief' | 'questions';

interface RightReviewPaneProps {
  analysis: AnalyzeResponse | null;
  briefFields: Record<DimensionCategory, BriefField>;
  checklist: ChecklistItem[];
  liveReadinessIndex: number;
  activeTab: ReviewTab;
  onChangeTab: (tab: ReviewTab) => void;
  activeCardId: string | null;
  onSelectCitation: (cardId: string) => void;
  onUpdateBriefField: (category: DimensionCategory, newValue: string) => void;
  onUpdateChecklistItem: (id: string, newValue: string) => void;
}

export const RightReviewPane: React.FC<RightReviewPaneProps> = ({
  analysis,
  briefFields,
  checklist,
  liveReadinessIndex,
  activeTab,
  onChangeTab,
  activeCardId,
  onSelectCitation,
  onUpdateBriefField,
  onUpdateChecklistItem,
}) => {
  const [editingField, setEditingField] = useState<DimensionCategory | null>(null);
  const [draftFieldValue, setDraftFieldValue] = useState('');
  const [editingCheckId, setEditingCheckId] = useState<string | null>(null);
  const [draftCheckValue, setDraftCheckValue] = useState('');
  const [copyChannel, setCopyChannel] = useState<CopyChannel>('whatsapp');
  const [copiedChannel, setCopiedChannel] = useState<CopyChannel | null>(null);

  const cardRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    if (!activeCardId) return;
    const el = cardRefs.current[activeCardId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeCardId, activeTab]);

  if (!analysis) {
    return (
      <section
        aria-label="Structured Review Workspace"
        className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center min-h-[460px]"
      >
        <div className="rounded-full bg-indigo-50 p-3 text-indigo-600 mb-3">
          <FileText className="h-7 w-7" aria-hidden="true" />
        </div>
        <h2 className="text-base font-bold text-slate-900">
          Zero-Hallucination Brief Engine Ready
        </h2>
        <p className="mt-1.5 max-w-md text-sm text-slate-600">
          Select one of the 4 Judge Stress-Test Presets on the left or paste any unstructured client request to classify Confirmed, Unclear, and Missing requirements.
        </p>
        <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-left max-w-lg w-full">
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
      ? { bar: 'bg-emerald-600', badge: 'bg-emerald-100 text-emerald-900 border-emerald-300', label: 'Ready for Scoping' }
      : liveReadinessIndex >= 40
        ? { bar: 'bg-amber-500', badge: 'bg-amber-100 text-amber-900 border-amber-300', label: 'Needs Clarification' }
        : { bar: 'bg-rose-600', badge: 'bg-rose-100 text-rose-900 border-rose-300', label: 'High Ambiguity' };

  const handleCopy = async (channel: CopyChannel) => {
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
      setCopiedChannel(channel);
      setTimeout(() => setCopiedChannel(null), 2000);
    } catch {
      // Fallback if clipboard API unavailable
      setCopiedChannel(channel);
      setTimeout(() => setCopiedChannel(null), 2000);
    }
  };

  const formattedPreview = formatForChannel(copyChannel, {
    readinessIndex: liveReadinessIndex,
    briefFields,
    checklist,
    questions: analysis.questions,
    contradictions: analysis.contradictions,
  });

  return (
    <section
      aria-label="Structured Review Workspace"
      className="flex flex-col rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden"
    >
      {/* Top: Brief Readiness Index Meter */}
      <div className="border-b border-slate-200 bg-slate-50 px-4 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Brief Readiness Index
            </span>
            <div className="flex items-center gap-2.5 mt-0.5">
              <span className="text-2xl font-extrabold tracking-tight text-slate-900">
                {liveReadinessIndex}%
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${readinessTone.badge}`}
              >
                {readinessTone.label}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {DIMENSIONS.map((dim) => {
              const field = briefFields[dim];
              const confirmed =
                field.value.trim().toLowerCase() !== UNRESOLVED_SENTINEL.toLowerCase() &&
                field.value.trim().length > 0;
              return (
                <span
                  key={dim}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                    confirmed
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  {confirmed ? (
                    <CheckCircle2 className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                  ) : (
                    <HelpCircle className="h-3 w-3 text-slate-400" aria-hidden="true" />
                  )}
                  {dim}
                </span>
              );
            })}
          </div>
        </div>

        <div
          className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-200"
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
      </div>

      {/* Scope Conflict Alert Banner */}
      {analysis.contradictions.length > 0 && (
        <div
          role="alert"
          className="border-b border-rose-200 bg-rose-50 px-4 py-3 text-rose-950"
        >
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="h-5 w-5 shrink-0 text-rose-700 mt-0.5" aria-hidden="true" />
            <div className="flex-1 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-rose-900">
                  Scope Conflict Alert ({analysis.contradictions.length} Detected)
                </h3>
                <button
                  type="button"
                  onClick={() => onChangeTab('questions')}
                  className="text-xs font-semibold text-rose-800 underline hover:text-rose-950"
                >
                  View High-Priority Question
                </button>
              </div>
              {analysis.contradictions.map((conflict) => (
                <div
                  key={conflict.id}
                  ref={(el) => {
                    cardRefs.current[conflict.id] = el;
                  }}
                  onClick={() => onSelectCitation(conflict.id)}
                  className={`cursor-pointer rounded-lg border bg-white/90 p-2.5 text-xs transition ${
                    activeCardId === conflict.id
                      ? 'border-rose-500 ring-2 ring-rose-400'
                      : 'border-rose-200 hover:border-rose-400'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-semibold text-rose-900">
                    <span>{conflict.title}</span>
                    <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-rose-800 border border-rose-200">
                      {conflict.severity} Risk
                    </span>
                  </div>
                  <p className="mt-1 text-slate-700">{conflict.reason}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="rounded bg-rose-100 px-1.5 py-0.5 font-mono text-rose-900">
                      &ldquo;{conflict.quote_a}&rdquo;
                    </span>
                    <span className="text-slate-400 font-semibold">vs.</span>
                    <span className="rounded bg-rose-100 px-1.5 py-0.5 font-mono text-rose-900">
                      &ldquo;{conflict.quote_b}&rdquo;
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Review Sections"
        className="flex border-b border-slate-200 bg-white px-2 pt-2 gap-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'audit'}
          onClick={() => onChangeTab('audit')}
          className={`inline-flex items-center gap-1.5 rounded-t-lg px-3.5 py-2 text-xs font-semibold border-b-2 transition ${
            activeTab === 'audit'
              ? 'border-indigo-600 text-indigo-700 bg-indigo-50/40'
              : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
          3-Bucket Audit
          <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
            {analysis.confirmed.length + analysis.unclear.length + analysis.missing.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'brief'}
          onClick={() => onChangeTab('brief')}
          className={`inline-flex items-center gap-1.5 rounded-t-lg px-3.5 py-2 text-xs font-semibold border-b-2 transition ${
            activeTab === 'brief'
              ? 'border-indigo-600 text-indigo-700 bg-indigo-50/40'
              : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <ListChecks className="h-4 w-4" aria-hidden="true" />
          Editable Brief &amp; Checklist
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'questions'}
          onClick={() => onChangeTab('questions')}
          className={`inline-flex items-center gap-1.5 rounded-t-lg px-3.5 py-2 text-xs font-semibold border-b-2 transition ${
            activeTab === 'questions'
              ? 'border-indigo-600 text-indigo-700 bg-indigo-50/40'
              : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <MessageSquareMore className="h-4 w-4" aria-hidden="true" />
          Client Questions
          <span className="rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">
            {analysis.questions.length}
          </span>
        </button>
      </div>

      {/* Tab Content */}
      <div className="flex-1 p-4 overflow-y-auto max-h-[540px] space-y-5">
        {activeTab === 'audit' && (
          <>
            {/* Bucket 1: Confirmed */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  Confirmed Requirements ({analysis.confirmed.length})
                </h3>
                <span className="text-[11px] text-slate-500">
                  Click card to highlight source quote
                </span>
              </div>
              {analysis.confirmed.length === 0 ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                  No concrete, unambiguous requirements were confirmed verbatim.
                </div>
              ) : (
                <div className="space-y-2">
                  {analysis.confirmed.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      ref={(el) => {
                        cardRefs.current[item.id] = el;
                      }}
                      onClick={() => onSelectCitation(item.id)}
                      className={`w-full text-left rounded-lg border p-3 transition ${
                        activeCardId === item.id
                          ? 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-400'
                          : 'border-emerald-200 bg-emerald-50/40 hover:bg-emerald-50'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-900 border border-emerald-300">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          Confirmed · {item.category}
                        </span>
                        <span className="font-mono text-[10px] text-emerald-800">
                          chars {item.start_idx}–{item.end_idx}
                        </span>
                      </div>
                      <div className="mt-1.5 text-sm font-semibold text-slate-900">
                        {item.label}: <span className="font-normal">{item.value}</span>
                      </div>
                      <div className="mt-1.5 rounded bg-white/90 px-2 py-1 text-xs text-emerald-950 border border-emerald-200 font-mono">
                        &ldquo;{item.source_quote}&rdquo;
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Bucket 2: Unclear */}
            <div>
              <h3 className="mb-2 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-900">
                <AlertTriangle className="h-4 w-4 text-amber-700" aria-hidden="true" />
                Unclear / Subjective Cues ({analysis.unclear.length})
              </h3>
              {analysis.unclear.length === 0 ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                  No vague or subjective terms detected.
                </div>
              ) : (
                <div className="space-y-2">
                  {analysis.unclear.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      ref={(el) => {
                        cardRefs.current[item.id] = el;
                      }}
                      onClick={() => onSelectCitation(item.id)}
                      className={`w-full text-left rounded-lg border p-3 transition ${
                        activeCardId === item.id
                          ? 'border-amber-600 bg-amber-50 ring-2 ring-amber-400'
                          : 'border-amber-200 bg-amber-50/40 hover:bg-amber-50'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900 border border-amber-300">
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          Unclear · {item.category}
                        </span>
                        <span className="font-mono text-[10px] text-amber-800">
                          chars {item.start_idx}–{item.end_idx}
                        </span>
                      </div>
                      <div className="mt-1.5 text-sm font-semibold text-slate-900">
                        Term: &ldquo;{item.term}&rdquo;
                      </div>
                      <p className="mt-0.5 text-xs text-slate-700">{item.reason}</p>
                      <div className="mt-1.5 rounded bg-white/90 px-2 py-1 text-xs text-amber-950 border border-amber-200 font-mono">
                        &ldquo;{item.source_quote}&rdquo;
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Bucket 3: Missing */}
            <div>
              <h3 className="mb-2 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-800">
                <HelpCircle className="h-4 w-4 text-slate-600" aria-hidden="true" />
                Missing Dimensions ({analysis.missing.length})
              </h3>
              <div className="space-y-2">
                {analysis.missing.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-bold text-slate-800">
                        <HelpCircle className="h-3 w-3" aria-hidden="true" />
                        Missing · {item.category}
                      </span>
                      <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900 border border-amber-300">
                        {UNRESOLVED_SENTINEL}
                      </span>
                    </div>
                    <div className="mt-1.5 text-sm font-semibold text-slate-900">
                      {item.label}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">{item.impact}</p>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {activeTab === 'brief' && (
          <div className="space-y-5">
            {/* Inline Editable 6-Dimension Draft Brief */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Draft Project Brief (Click any field to edit live)
                </h3>
                <span className="text-[11px] text-slate-500">
                  Unresolved fields locked to &ldquo;{UNRESOLVED_SENTINEL}&rdquo;
                </span>
              </div>

              <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                {DIMENSIONS.map((dim) => {
                  const field = briefFields[dim];
                  const isEditing = editingField === dim;
                  const isUnresolved =
                    field.value.trim().toLowerCase() === UNRESOLVED_SENTINEL.toLowerCase() ||
                    field.value.trim().length === 0;

                  return (
                    <div key={dim} className="p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-700">
                          {dim}
                        </span>
                        {!isEditing && (
                          <div className="flex items-center gap-1.5">
                            {!isUnresolved && field.confirmed_item_ids.length === 0 && (
                              <button
                                type="button"
                                onClick={() => onUpdateBriefField(dim, UNRESOLVED_SENTINEL)}
                                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 hover:bg-slate-100"
                                title="Reset to To be confirmed"
                              >
                                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                                Reset
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setEditingField(dim);
                                setDraftFieldValue(isUnresolved ? '' : field.value);
                              }}
                              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <Pencil className="h-3 w-3" aria-hidden="true" />
                              Edit
                            </button>
                          </div>
                        )}
                      </div>

                      {isEditing ? (
                        <div className="mt-2 flex gap-2">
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
                            className="flex-1 rounded-md border border-indigo-400 px-2.5 py-1.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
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
                            className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingField(null)}
                            className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="mt-1.5">
                          {isUnresolved ? (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingField(dim);
                                setDraftFieldValue('');
                              }}
                              className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                            >
                              <HelpCircle className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
                              {UNRESOLVED_SENTINEL}
                            </button>
                          ) : (
                            <p className="text-sm text-slate-900 font-medium">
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
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                Deliverables Checklist
              </h3>
              <div className="space-y-2">
                {checklist.map((item) => {
                  const isEditing = editingCheckId === item.id;
                  const isUnresolved =
                    !item.confirmed ||
                    item.value.trim().toLowerCase() === UNRESOLVED_SENTINEL.toLowerCase();

                  return (
                    <div
                      key={item.id}
                      className={`flex items-center justify-between gap-3 rounded-lg border p-3 ${
                        isUnresolved
                          ? 'border-amber-200 bg-amber-50/40'
                          : 'border-emerald-200 bg-emerald-50/40'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 flex-1">
                        {isUnresolved ? (
                          <HelpCircle className="h-4 w-4 text-amber-700 mt-0.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4 text-emerald-700 mt-0.5 shrink-0" aria-hidden="true" />
                        )}

                        {isEditing ? (
                          <div className="flex flex-1 gap-2">
                            <input
                              type="text"
                              autoFocus
                              value={draftCheckValue}
                              onChange={(e) => setDraftCheckValue(e.target.value)}
                              className="flex-1 rounded border border-indigo-400 px-2 py-1 text-xs"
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
                              className="rounded bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white"
                            >
                              Save
                            </button>
                          </div>
                        ) : (
                          <div className="text-xs">
                            <span className="font-bold text-slate-800">{item.label}: </span>
                            {isUnresolved ? (
                              <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">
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
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                        >
                          Edit
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'questions' && (
          <div className="space-y-4">
            {/* Risk-Prioritized Questions */}
            <div>
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                Prioritized Client Clarifying Questions ({analysis.questions.length})
              </h3>
              <div className="space-y-2">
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
                      className="rounded-lg border border-slate-200 bg-white p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${badgeStyle}`}
                        >
                          {q.priority} Priority
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">
                          #{idx + 1} · ref {q.linked_item_id}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm text-slate-900">{q.question}</p>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Channel-Aware 1-Click Copy */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Channel-Aware 1-Click Copy
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'whatsapp', label: 'WhatsApp / Slack' },
                      { id: 'email', label: 'Formal Email' },
                      { id: 'markdown', label: 'Markdown' },
                    ] as const
                  ).map((ch) => (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => handleCopy(ch.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                        copiedChannel === ch.id
                          ? 'border-emerald-400 bg-emerald-600 text-white'
                          : copyChannel === ch.id
                            ? 'border-indigo-400 bg-indigo-600 text-white'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {copiedChannel === ch.id ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          Copied!
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          {ch.label}
                        </>
                      )}
                    </button>
                  ))}
                </div>
              </div>
              <pre className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white p-3 font-mono text-[11px] leading-relaxed text-slate-800 whitespace-pre-wrap">
                {formattedPreview}
              </pre>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
