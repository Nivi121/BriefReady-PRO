import { useMemo, useRef, useState } from 'react';
import { AlertCircle, ShieldCheck } from 'lucide-react';
import { ActionOutputPane } from './components/ActionOutputPane';
import { LeftSourcePane } from './components/LeftSourcePane';
import { RightReviewPane } from './components/RightReviewPane';
import type {
  AnalyzeResponse,
  BriefField,
  ChecklistItem,
  DimensionCategory,
  HighlightSpan,
  MergeReplyResponse,
  VersionDiff,
} from './types';
import {
  mergeStaticClientFallback,
  runStaticClientFallback,
} from './utils/clientFallback';
import {
  applyPiiShield,
  rehydrateAnalysisResponse,
  type PiiShieldResult,
} from './utils/piiShield';
import {
  BUILTIN_PROFILES,
  calculateLiveReadinessIndex,
  evaluateProfileGate,
} from './utils/readiness';

const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export function App() {
  const [inputText, setInputText] = useState('');
  const [privacyEnabled, setPrivacyEnabled] = useState(true);
  const [analysis, setAnalysis] = useState<AnalyzeResponse | null>(null);
  const [backendAnalysis, setBackendAnalysis] = useState<AnalyzeResponse | null>(null);
  const [lastShield, setLastShield] = useState<PiiShieldResult | null>(null);
  const [isLocked, setIsLocked] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isMerging, setIsMerging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [emptyPrompt, setEmptyPrompt] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  const [selectedProfileId, setSelectedProfileId] = useState<string>('web_app');
  const [briefVersion, setBriefVersion] = useState<number>(1);
  const [versionDiff, setVersionDiff] = useState<VersionDiff | null>(null);

  const [activeHighlightId, setActiveHighlightId] = useState<string | null>(null);
  const [editableBriefFields, setEditableBriefFields] = useState<Record<
    DimensionCategory,
    BriefField
  > | null>(null);
  const [editableChecklist, setEditableChecklist] = useState<ChecklistItem[]>([]);

  const selectedProfile = useMemo(
    () =>
      BUILTIN_PROFILES.find((p) => p.id === selectedProfileId) ??
      BUILTIN_PROFILES[0],
    [selectedProfileId]
  );

  const shieldPreview = useMemo(
    () => applyPiiShield(inputText, privacyEnabled),
    [inputText, privacyEnabled]
  );

  const liveReadinessIndex = useMemo(() => {
    if (!analysis || !editableBriefFields) return 0;
    return calculateLiveReadinessIndex(
      editableBriefFields,
      analysis.unclear,
      selectedProfile
    );
  }, [analysis, editableBriefFields, selectedProfile]);

  const profileGate = useMemo(() => {
    if (!analysis || !editableBriefFields) {
      return {
        readyForEstimate: false,
        blockingDimensions: [] as DimensionCategory[],
      };
    }
    return evaluateProfileGate(
      editableBriefFields,
      liveReadinessIndex,
      selectedProfile,
      analysis.contradictions.some((c) => c.severity === 'High')
    );
  }, [analysis, editableBriefFields, liveReadinessIndex, selectedProfile]);

  const handleAnalyze = async (overrideText?: string) => {
    if (inFlightRef.current) return;

    const targetText = overrideText !== undefined ? overrideText : inputText;
    setErrorMsg(null);
    setEmptyPrompt(null);
    setActiveHighlightId(null);

    const shield = applyPiiShield(targetText, privacyEnabled);
    setLastShield(shield);

    if (shield.maskedText.length > 50_000) {
      setErrorMsg(
        `Input is ${shield.maskedText.length.toLocaleString()} characters (limit: 50,000). Please shorten the request before analyzing.`
      );
      return;
    }

    if (!targetText.trim()) {
      const emptyResult = runStaticClientFallback('');
      setBackendAnalysis(emptyResult);
      setAnalysis(emptyResult);
      setEditableBriefFields(emptyResult.brief_fields);
      setEditableChecklist(emptyResult.deliverables_checklist);
      setBriefVersion(1);
      setVersionDiff(null);
      setIsLocked(false);
      setEmptyPrompt(
        'Please paste a client request or select a Judge Stress-Test Preset above — all unstated dimensions safely remain "To be confirmed" (0% readiness).'
      );
      return;
    }

    inFlightRef.current = true;
    setIsLoading(true);

    try {
      let rawData: AnalyzeResponse | null = null;

      try {
        const response = await fetch(`${API_BASE_URL}/api/analyze`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ raw_text: shield.maskedText }),
        });

        if (response.ok) {
          rawData = (await response.json()) as AnalyzeResponse;
        } else if (response.status === 404 || response.status === 405) {
          rawData = runStaticClientFallback(shield.maskedText);
        } else {
          let detail = `Server returned HTTP ${response.status}`;
          try {
            const errJson = (await response.json()) as { detail?: string };
            if (errJson.detail) detail = errJson.detail;
          } catch {
            // ignore JSON parse errors
          }
          throw new Error(detail);
        }
      } catch (networkErr) {
        if (networkErr instanceof TypeError && !API_BASE_URL) {
          rawData = runStaticClientFallback(shield.maskedText);
        } else {
          throw networkErr;
        }
      }

      const rehydrated = rehydrateAnalysisResponse(rawData, shield);

      setBackendAnalysis(rawData);
      setAnalysis(rehydrated);
      setEditableBriefFields(rehydrated.brief_fields);
      setEditableChecklist(rehydrated.deliverables_checklist);
      setBriefVersion(1);
      setVersionDiff(null);
      setIsLocked(true);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to reach BriefReady Pro API.';
      setErrorMsg(message);
    } finally {
      inFlightRef.current = false;
      setIsLoading(false);
    }
  };

  const handleMergeReply = async (replyText: string) => {
    if (inFlightRef.current || !analysis || !replyText.trim()) return;
    setErrorMsg(null);

    const replyShield = applyPiiShield(replyText, privacyEnabled, lastShield);
    const prevBriefForMerge = backendAnalysis ?? analysis;
    inFlightRef.current = true;
    setIsMerging(true);

    try {
      let mergeData: MergeReplyResponse;

      try {
        const response = await fetch(`${API_BASE_URL}/api/analyze/merge`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            previous_brief: prevBriefForMerge,
            previous_version: briefVersion,
            client_reply: replyShield.maskedText,
            domain_profile_id: selectedProfile.id,
            retention_mode: 'ephemeral',
            source_label: `Client Reply v${briefVersion + 1}`,
          }),
        });

        if (response.ok) {
          mergeData = (await response.json()) as MergeReplyResponse;
        } else if (response.status === 404 || response.status === 405) {
          mergeData = mergeStaticClientFallback({
            previousBrief: prevBriefForMerge,
            previousVersion: briefVersion,
            clientReply: replyShield.maskedText,
            profile: selectedProfile,
            retentionMode: 'ephemeral',
          });
        } else {
          let detail = `Server returned HTTP ${response.status}`;
          try {
            const errJson = (await response.json()) as { detail?: string };
            if (errJson.detail) detail = errJson.detail;
          } catch {
            // ignore JSON parse errors
          }
          throw new Error(detail);
        }
      } catch (networkErr) {
        if (networkErr instanceof TypeError && !API_BASE_URL) {
          mergeData = mergeStaticClientFallback({
            previousBrief: prevBriefForMerge,
            previousVersion: briefVersion,
            clientReply: replyShield.maskedText,
            profile: selectedProfile,
            retentionMode: 'ephemeral',
          });
        } else {
          throw networkErr;
        }
      }

      const prevOrig = lastShield?.originalText ?? analysis.raw_text;
      const prevMasked = lastShield?.maskedText ?? analysis.raw_text;
      const sepOrig = prevOrig ? 2 : 0;
      const sepMasked = prevMasked ? 2 : 0;

      const combinedShield: PiiShieldResult = {
        originalText: prevOrig ? `${prevOrig}\n\n${replyText}` : replyText,
        maskedText: mergeData.merged_brief.raw_text,
        tokenMap: {
          ...(lastShield?.tokenMap ?? {}),
          ...replyShield.tokenMap,
        },
        entries: [...(lastShield?.entries ?? []), ...replyShield.entries],
        segments: [
          ...(lastShield?.segments ?? []),
          ...(prevOrig
            ? [
                {
                  origStart: prevOrig.length,
                  origEnd: prevOrig.length + 2,
                  maskedStart: prevMasked.length,
                  maskedEnd: prevMasked.length + 2,
                  isToken: false,
                },
              ]
            : []),
          ...replyShield.segments.map((s) => ({
            ...s,
            origStart: s.origStart + prevOrig.length + sepOrig,
            origEnd: s.origEnd + prevOrig.length + sepOrig,
            maskedStart: s.maskedStart + prevMasked.length + sepMasked,
            maskedEnd: s.maskedEnd + prevMasked.length + sepMasked,
          })),
        ],
        enabled: privacyEnabled,
      };

      const rehydratedMerged = rehydrateAnalysisResponse(
        mergeData.merged_brief,
        combinedShield
      );
      setBackendAnalysis(mergeData.merged_brief);
      setLastShield(combinedShield);
      setAnalysis(rehydratedMerged);
      setEditableBriefFields(rehydratedMerged.brief_fields);
      setEditableChecklist(rehydratedMerged.deliverables_checklist);
      setBriefVersion(mergeData.version);
      setVersionDiff(mergeData.diff);
      setIsLocked(true);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to merge client reply.';
      setErrorMsg(message);
    } finally {
      inFlightRef.current = false;
      setIsMerging(false);
    }
  };

  const handleSelectSpan = (span: HighlightSpan) => {
    setActiveHighlightId(span.targetCardId);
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
    const isTbc = newValue.trim().toLowerCase() === 'to be confirmed';
    setEditableChecklist((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        return {
          ...item,
          value: newValue,
          confirmed: !isTbc,
        };
      })
    );
    if (id === 'deliv-tbc' && !isTbc) {
      handleUpdateBriefField('Deliverables', newValue);
    }
  };

  return (
    <div className="min-h-screen lg:h-screen bg-slate-50 text-slate-900 flex flex-col lg:overflow-hidden">
      {/* Compact Header */}
      <header className="shrink-0 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2 px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-extrabold tracking-tight text-slate-900">
                  BriefReady Pro
                </h1>
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 border border-emerald-200">
                  Zero-Hallucination Engine
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                4-Stage Neuro-Symbolic Pipeline · Stateless · Strict Verbatim Grounding
              </p>
            </div>
          </div>

          <span className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600">
            Golden Rule: Unstated = <strong className="text-slate-900">To be confirmed</strong>
          </span>
        </div>
      </header>

      {/* 3-Column Parallel Cockpit Workspace (Zero Bottom Overflow) */}
      <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-3 flex flex-col min-h-0">
        {errorMsg && (
          <div
            role="alert"
            className="mb-3 shrink-0 flex items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs text-rose-900"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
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

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 flex-1 min-h-0">
          {/* Panel 1: Source Input, PII Shield, Presets & Grounded Spans */}
          <div className="lg:col-span-4 flex flex-col min-h-0">
            <LeftSourcePane
              inputText={inputText}
              onChangeInput={(text) => {
                setInputText(text);
                if (emptyPrompt && text.trim()) setEmptyPrompt(null);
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
              emptyPrompt={emptyPrompt}
              activeHighlightId={activeHighlightId}
              onSelectSpan={handleSelectSpan}
            />
          </div>

          {/* Panel 2: Readiness Index, Scope Conflict Alerts & 3-Bucket Audit */}
          <div className="lg:col-span-4 flex flex-col min-h-0">
            <RightReviewPane
              analysis={analysis}
              briefFields={editableBriefFields}
              liveReadinessIndex={liveReadinessIndex}
              briefVersion={briefVersion}
              selectedProfile={selectedProfile}
              onChangeProfile={setSelectedProfileId}
              readyForEstimate={profileGate.readyForEstimate}
              blockingDimensions={profileGate.blockingDimensions}
              activeCardId={activeHighlightId}
              onSelectCitation={handleSelectCitation}
            />
          </div>

          {/* Panel 3: Judge Mode Audit Telemetry, Editable Brief, Checklist & 1-Click Copy */}
          <div className="lg:col-span-4 flex flex-col min-h-0">
            <ActionOutputPane
              analysis={analysis}
              shieldResult={lastShield}
              briefFields={editableBriefFields}
              checklist={editableChecklist}
              liveReadinessIndex={liveReadinessIndex}
              briefVersion={briefVersion}
              versionDiff={versionDiff}
              isMerging={isMerging}
              onMergeReply={handleMergeReply}
              onUpdateBriefField={handleUpdateBriefField}
              onUpdateChecklistItem={handleUpdateChecklistItem}
            />
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;
