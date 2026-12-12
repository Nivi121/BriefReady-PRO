import { useMemo, useState } from 'react';
import { AlertCircle, ShieldCheck } from 'lucide-react';
import { JudgeAuditDrawer } from './components/JudgeAuditDrawer';
import { LeftSourcePane } from './components/LeftSourcePane';
import { RightReviewPane, type ReviewTab } from './components/RightReviewPane';
import type {
  AnalyzeResponse,
  BriefField,
  ChecklistItem,
  DimensionCategory,
  HighlightSpan,
} from './types';
import {
  applyPiiShield,
  rehydrateAnalysisResponse,
  type PiiShieldResult,
} from './utils/piiShield';
import { calculateLiveReadinessIndex } from './utils/readiness';

const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export function App() {
  const [inputText, setInputText] = useState('');
  const [privacyEnabled, setPrivacyEnabled] = useState(true);
  const [analysis, setAnalysis] = useState<AnalyzeResponse | null>(null);
  const [lastShield, setLastShield] = useState<PiiShieldResult | null>(null);
  const [isLocked, setIsLocked] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ReviewTab>('audit');
  const [activeHighlightId, setActiveHighlightId] = useState<string | null>(null);
  const [editableBriefFields, setEditableBriefFields] = useState<Record<
    DimensionCategory,
    BriefField
  > | null>(null);
  const [editableChecklist, setEditableChecklist] = useState<ChecklistItem[]>([]);

  const shieldPreview = useMemo(
    () => applyPiiShield(inputText, privacyEnabled),
    [inputText, privacyEnabled]
  );

  const liveReadinessIndex = useMemo(() => {
    if (!analysis || !editableBriefFields) return 0;
    return calculateLiveReadinessIndex(editableBriefFields, analysis.unclear);
  }, [analysis, editableBriefFields]);

  const handleAnalyze = async (overrideText?: string) => {
    const targetText = overrideText !== undefined ? overrideText : inputText;
    setErrorMsg(null);
    setIsLoading(true);
    setActiveHighlightId(null);

    const shield = applyPiiShield(targetText, privacyEnabled);
    setLastShield(shield);

    try {
      const response = await fetch(`${API_BASE_URL}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw_text: shield.maskedText }),
      });

      if (!response.ok) {
        let detail = `Server returned HTTP ${response.status}`;
        try {
          const errJson = (await response.json()) as { detail?: string };
          if (errJson.detail) detail = errJson.detail;
        } catch {
          // ignore JSON parse errors
        }
        throw new Error(detail);
      }

      const rawData = (await response.json()) as AnalyzeResponse;
      const rehydrated = rehydrateAnalysisResponse(rawData, shield);

      setAnalysis(rehydrated);
      setEditableBriefFields(rehydrated.brief_fields);
      setEditableChecklist(rehydrated.deliverables_checklist);
      setIsLocked(true);
      setActiveTab('audit');
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to reach BriefReady Pro API.';
      setErrorMsg(message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSelectSpan = (span: HighlightSpan) => {
    setActiveHighlightId(span.targetCardId);
    if (span.targetTab === 'confirmed' || span.targetTab === 'unclear') {
      setActiveTab('audit');
    } else if (span.targetTab === 'conflicts') {
      setActiveTab('audit');
    }
  };

  const handleSelectCitation = (cardId: string) => {
    setActiveHighlightId(cardId);
  };

  const handleUpdateBriefField = (category: DimensionCategory, newValue: string) => {
    setEditableBriefFields((prev) => {
      if (!prev) return prev;
      const isTbc = newValue.trim().toLowerCase() === 'to be confirmed';
      return {
        ...prev,
        [category]: {
          ...prev[category],
          value: newValue,
          status: isTbc ? 'To be confirmed' : 'Confirmed',
          confirmed_item_ids: isTbc ? [] : prev[category].confirmed_item_ids,
        },
      };
    });
  };

  const handleUpdateChecklistItem = (id: string, newValue: string) => {
    setEditableChecklist((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const isTbc = newValue.trim().toLowerCase() === 'to be confirmed';
        return {
          ...item,
          value: newValue,
          confirmed: !isTbc,
        };
      })
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Header */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold tracking-tight text-slate-900">
                  BriefReady Pro
                </h1>
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800 border border-emerald-200">
                  Zero-Hallucination Engine
                </span>
              </div>
              <p className="text-xs text-slate-500">
                4-Stage Neuro-Symbolic Pipeline · Stateless · Strict Verbatim Grounding
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-600">
            <span className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium">
              Golden Rule: Unstated = <strong className="text-slate-900">To be confirmed</strong>
            </span>
          </div>
        </div>
      </header>

      {/* Main Split-Screen Workspace */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-5 flex flex-col">
        {errorMsg && (
          <div
            role="alert"
            className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-900"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 shrink-0 text-rose-700" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-xs font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 flex-1 items-stretch">
          <div className="lg:col-span-5 flex flex-col">
            <LeftSourcePane
              inputText={inputText}
              onChangeInput={(text) => {
                setInputText(text);
                if (isLocked) setIsLocked(false);
              }}
              privacyEnabled={privacyEnabled}
              onTogglePrivacy={() => setPrivacyEnabled((p) => !p)}
              shieldPreview={shieldPreview}
              analysis={analysis}
              isLocked={isLocked}
              onUnlockEdit={() => setIsLocked(false)}
              onAnalyze={handleAnalyze}
              isLoading={isLoading}
              activeHighlightId={activeHighlightId}
              onSelectSpan={handleSelectSpan}
            />
          </div>

          <div className="lg:col-span-7 flex flex-col">
            <RightReviewPane
              analysis={analysis}
              briefFields={
                editableBriefFields ??
                (analysis?.brief_fields as Record<DimensionCategory, BriefField>)
              }
              checklist={editableChecklist}
              liveReadinessIndex={liveReadinessIndex}
              activeTab={activeTab}
              onChangeTab={setActiveTab}
              activeCardId={activeHighlightId}
              onSelectCitation={handleSelectCitation}
              onUpdateBriefField={handleUpdateBriefField}
              onUpdateChecklistItem={handleUpdateChecklistItem}
            />
          </div>
        </div>

        {/* Collapsible Judge Mode Verification Audit Drawer */}
        <JudgeAuditDrawer analysis={analysis} shieldResult={lastShield} />
      </main>
    </div>
  );
}

export default App;
