import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  EyeOff,
  FileCode2,
  Image as ImageIcon,
  Info,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  computeInputHygieneScore,
  detectSensitiveData,
  detectorTypeLabel,
  maskFindings,
  maskSingleFinding,
  restorePlaceholders,
  SAMPLE_FAKE_ENV,
  SAMPLE_MESSAGE_WITH_SECRETS,
  type DeepCheckSpan,
  type DetectorType,
  type Finding,
  type MaskEntry,
} from '../../engine';
import { PracticeChat } from './PracticeChat';

interface InputGuardProps {
  onLoadFakeScreenshot?: () => void;
  onFindingsMasked?: (secretsCount: number, piiCount: number) => void;
  onInputScoreChange?: (score: number) => void;
  onDeepCheck?: (
    text: string,
    existingTypes: DetectorType[],
  ) => Promise<{ spans: DeepCheckSpan[]; notice?: string }>;
}

interface TextSegment {
  text: string;
  finding: Finding | null;
}

function buildSegments(text: string, findings: Finding[]): TextSegment[] {
  if (!text) return [];
  const sorted = [...findings].sort((a, b) => a.start - b.start);
  const segments: TextSegment[] = [];
  let cursor = 0;

  for (const f of sorted) {
    if (f.start < cursor || f.end > text.length) continue;
    if (f.start > cursor) {
      segments.push({ text: text.slice(cursor, f.start), finding: null });
    }
    segments.push({ text: text.slice(f.start, f.end), finding: f });
    cursor = f.end;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), finding: null });
  }
  return segments;
}

export function InputGuard({
  onLoadFakeScreenshot,
  onFindingsMasked,
  onInputScoreChange,
  onDeepCheck,
}: InputGuardProps) {
  const [text, setText] = useState(SAMPLE_MESSAGE_WITH_SECRETS);
  const [ignoredTypes, setIgnoredTypes] = useState<Set<DetectorType>>(new Set());
  const [ignoredValues, setIgnoredValues] = useState<Set<string>>(new Set());
  const [maskMap, setMaskMap] = useState<Map<string, MaskEntry>>(new Map());
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Restore panel state
  const [showRestoreDrawer, setShowRestoreDrawer] = useState(false);
  const [replyInput, setReplyInput] = useState('');
  const [copiedRestored, setCopiedRestored] = useState(false);

  // Opt-in Deep Check state
  const [deepCheckEnabled, setDeepCheckEnabled] = useState(false);
  const [showDeepConsent, setShowDeepConsent] = useState(false);
  const [deepSpans, setDeepSpans] = useState<DeepCheckSpan[]>([]);
  const [deepLoading, setDeepLoading] = useState(false);
  const [deepNotice, setDeepNotice] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);

  const localFindings = useMemo(
    () => detectSensitiveData(text, { ignoredTypes, ignoredValues }),
    [text, ignoredTypes, ignoredValues],
  );

  const findings = useMemo(() => {
    if (!deepCheckEnabled || deepSpans.length === 0) return localFindings;
    const merged: Finding[] = [...localFindings];
    deepSpans.forEach((span, idx) => {
      if (span.start < 0 || span.end > text.length || span.start >= span.end) return;
      const overlaps = merged.some((m) => !(span.end <= m.start || span.start >= m.end));
      if (!overlaps) {
        merged.push({
          id: `deep_${idx}_${span.start}`,
          type: 'contextual_pii',
          severity: span.severity,
          start: span.start,
          end: span.end,
          value: text.slice(span.start, span.end),
          reason: span.reason,
          placeholder: `[PII_${merged.length + 1}]`,
          source: 'deep_check',
        });
      }
    });
    return merged.sort((a, b) => a.start - b.start);
  }, [localFindings, deepCheckEnabled, deepSpans, text]);

  const inputScore = useMemo(() => computeInputHygieneScore(findings), [findings]);

  useEffect(() => {
    onInputScoreChange?.(inputScore);
  }, [inputScore, onInputScoreChange]);

  const selectedFinding = useMemo(
    () => findings.find((f) => f.id === selectedFindingId) ?? null,
    [findings, selectedFindingId],
  );

  const segments = useMemo(() => buildSegments(text, findings), [text, findings]);

  const syncScroll = () => {
    if (textareaRef.current && backdropRef.current) {
      backdropRef.current.scrollTop = textareaRef.current.scrollTop;
      backdropRef.current.scrollLeft = textareaRef.current.scrollLeft;
    }
  };

  useEffect(() => {
    const el = textareaRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      syncScroll();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const recordMaskStats = (entries: MaskEntry[]) => {
    if (!onFindingsMasked || entries.length === 0) return;
    let secrets = 0;
    let pii = 0;
    for (const e of entries) {
      if (
        e.type === 'api_key' ||
        e.type === 'jwt' ||
        e.type === 'pem_key' ||
        e.type === 'db_url' ||
        e.type === 'password_phrase' ||
        e.type === 'high_entropy_secret'
      ) {
        secrets += 1;
      } else {
        pii += 1;
      }
    }
    onFindingsMasked(secrets, pii);
  };

  const handleMaskAll = () => {
    if (findings.length === 0) return;
    const { result, map } = maskFindings(text, findings, maskMap);
    setText(result.maskedText);
    setMaskMap(map);
    setDeepSpans([]);
    setSelectedFindingId(null);
    setShowRestoreDrawer(true);
    recordMaskStats(result.entries);
  };

  const handleMaskOne = (finding: Finding) => {
    const { result, map } = maskSingleFinding(text, finding, maskMap);
    setText(result.maskedText);
    setMaskMap(map);
    setDeepSpans([]);
    setSelectedFindingId(null);
    setShowRestoreDrawer(true);
    recordMaskStats(result.entries);
  };

  const handleCopySafe = async () => {
    const { result, map } = maskFindings(text, findings, maskMap);
    if (findings.length > 0) {
      setMaskMap(map);
      recordMaskStats(result.entries);
    }
    try {
      await navigator.clipboard.writeText(result.maskedText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setText(result.maskedText);
    }
  };

  const handleRunDeepCheck = async (targetText: string) => {
    if (!onDeepCheck || !targetText.trim()) return;
    setDeepLoading(true);
    setDeepNotice(null);
    try {
      const existingTypes = Array.from(new Set(localFindings.map((f) => f.type)));
      const res = await onDeepCheck(targetText, existingTypes);
      setDeepSpans(res.spans);
      if (res.notice) setDeepNotice(res.notice);
    } catch (err) {
      setDeepNotice(err instanceof Error ? err.message : 'Deep Check could not complete.');
    } finally {
      setDeepLoading(false);
    }
  };

  const restoredOutput = useMemo(
    () => restorePlaceholders(replyInput || text, maskMap),
    [replyInput, text, maskMap],
  );

  return (
    <div className="space-y-6">
      {/* Sample Presets & Top Action Row matching editorial design */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-500 mr-1">One-tap samples:</span>
          <button
            type="button"
            onClick={() => {
              setText(SAMPLE_MESSAGE_WITH_SECRETS);
              setSelectedFindingId(null);
              setDeepSpans([]);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-slate-100 hover:bg-[#E8F7F4] text-slate-700 hover:text-[#183A63] border border-slate-200 transition-colors cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#3E9B8A]" aria-hidden="true" />
            Try fake secrets
          </button>
          <button
            type="button"
            onClick={() => {
              setText(SAMPLE_FAKE_ENV);
              setSelectedFindingId(null);
              setDeepSpans([]);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-slate-100 hover:bg-[#E8F7F4] text-slate-700 hover:text-[#183A63] border border-slate-200 transition-colors cursor-pointer"
          >
            <FileCode2 className="w-3.5 h-3.5 text-[#183A63]" aria-hidden="true" />
            Try fake .env
          </button>
          {onLoadFakeScreenshot && (
            <button
              type="button"
              onClick={onLoadFakeScreenshot}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-slate-100 hover:bg-[#E8F7F4] text-slate-700 hover:text-[#183A63] border border-slate-200 transition-colors cursor-pointer"
            >
              <ImageIcon className="w-3.5 h-3.5 text-[#183A63]" aria-hidden="true" />
              Try fake screenshot
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={findings.length === 0}
            onClick={handleMaskAll}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold bg-[#183A63] hover:bg-[#0F172A] disabled:opacity-40 disabled:cursor-not-allowed text-white shadow-xs transition-colors cursor-pointer"
          >
            <EyeOff className="w-3.5 h-3.5 text-[#57B8A6]" aria-hidden="true" />
            Mask All ({findings.length})
          </button>
          <button
            type="button"
            disabled={!text}
            onClick={handleCopySafe}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 border border-slate-200 transition-colors cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#3E9B8A]" aria-hidden="true" />
                Copied safe
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                Copy safe
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => setShowRestoreDrawer((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
              showRestoreDrawer
                ? 'bg-[#E8F7F4] text-[#183A63] border-[#57B8A6]/50'
                : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Restore Reply
          </button>
          <button
            type="button"
            onClick={() => {
              if (deepCheckEnabled) {
                setDeepCheckEnabled(false);
                setDeepSpans([]);
                setDeepNotice(null);
              } else {
                setShowDeepConsent(true);
              }
            }}
            aria-pressed={deepCheckEnabled}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
              deepCheckEnabled
                ? 'bg-[#E8F7F4] text-[#183A63] border-[#57B8A6]'
                : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
            }`}
          >
            Deep Check: {deepCheckEnabled ? 'ON' : 'OFF'}
          </button>
          {deepCheckEnabled && text.trim() && (
            <button
              type="button"
              disabled={deepLoading}
              onClick={() => handleRunDeepCheck(text)}
              className="px-3 py-1.5 rounded-full text-xs font-semibold bg-[#57B8A6] hover:bg-[#3E9B8A] disabled:opacity-50 text-white cursor-pointer"
            >
              {deepLoading ? 'Checking…' : 'Run Deep Check'}
            </button>
          )}
        </div>
      </div>

      {showDeepConsent && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label="Deep Check consent"
          className="rounded-2xl border border-[#57B8A6]/40 bg-[#E8F7F4]/70 p-4 text-xs text-slate-700 space-y-2"
        >
          <p className="font-bold text-sm text-[#183A63]">Enable opt-in Deep Check?</p>
          <p>
            By default, 100% of detection runs locally in your browser. Enabling Deep Check sends the
            current text box contents to the <code className="font-mono text-[#183A63]">deep-check</code>{' '}
            Edge Function (or deterministic Demo fallback) to flag contextual items like person names,
            health details, or confidential business notes. Nothing is stored in the database.
          </p>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setDeepCheckEnabled(true);
                setShowDeepConsent(false);
                if (text.trim()) void handleRunDeepCheck(text);
              }}
              className="px-4 py-1.5 rounded-full bg-[#183A63] hover:bg-[#0F172A] text-white font-semibold cursor-pointer"
            >
              Allow &amp; Run Deep Check
            </button>
            <button
              type="button"
              onClick={() => setShowDeepConsent(false)}
              className="px-4 py-1.5 rounded-full bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 cursor-pointer"
            >
              Keep 100% Local
            </button>
          </div>
        </div>
      )}

      {deepNotice && (
        <p className="text-xs text-[#183A63] bg-[#E8F7F4] border border-[#57B8A6]/40 rounded-xl px-3 py-2">
          {deepNotice}
        </p>
      )}

      {/* Two-Column Workspace matching landing page: Mirrored Editor (Left) + Live Findings (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Mirrored Underline Prompt Box */}
        <div className="lg:col-span-7 flex flex-col">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2 flex items-center justify-between gap-2">
            <span>Prompt / Message Draft (Edit freely)</span>
            <div className="flex items-center gap-3 normal-case">
              <span className="text-[#3E9B8A] font-medium">
                {findings.length > 0 ? `${findings.length} found locally` : 'Live scanning locally…'}
              </span>
              {text && (
                <button
                  type="button"
                  onClick={() => {
                    setText('');
                    setDeepSpans([]);
                    setSelectedFindingId(null);
                  }}
                  aria-label="Clear input text"
                  className="inline-flex items-center gap-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="relative rounded-2xl border border-slate-200 bg-slate-50/60 focus-within:bg-white focus-within:ring-2 focus-within:ring-[#57B8A6] focus-within:border-transparent overflow-hidden transition-all">
            <div
              ref={backdropRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 p-4 font-mono text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words overflow-auto text-transparent"
            >
              {segments.map((seg, i) => {
                if (!seg.finding) {
                  return <span key={i}>{seg.text}</span>;
                }
                const isCritOrHigh =
                  seg.finding.severity === 'critical' || seg.finding.severity === 'high';
                return (
                  <mark
                    key={seg.finding.id}
                    className={`rounded-sm text-transparent underline decoration-2 underline-offset-4 ${
                      isCritOrHigh
                        ? 'bg-rose-500/15 decoration-rose-500'
                        : 'bg-amber-500/20 decoration-amber-500'
                    }`}
                  >
                    {seg.text}
                  </mark>
                );
              })}
              {text.endsWith('\n') ? ' ' : null}
            </div>

            <textarea
              ref={textareaRef}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                if (deepSpans.length > 0) setDeepSpans([]);
              }}
              onScroll={syncScroll}
              rows={9}
              spellCheck={false}
              aria-label="Prompt or text to inspect for sensitive data"
              placeholder="Paste text containing API keys, JWTs, CNIC numbers, or database URLs..."
              className="relative z-10 w-full min-h-[240px] resize-y bg-transparent p-4 font-mono text-xs sm:text-sm leading-relaxed text-slate-800 placeholder:text-slate-400 focus:outline-none"
            />
          </div>

          {/* Selected Finding Action Popover */}
          {selectedFinding && (
            <div
              role="region"
              aria-label="Selected finding details"
              className="mt-3 rounded-2xl border border-slate-200 bg-white p-3.5 text-xs space-y-2 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                      selectedFinding.severity === 'critical'
                        ? 'bg-rose-100 text-rose-700 border-rose-200'
                        : selectedFinding.severity === 'high'
                          ? 'bg-amber-100 text-amber-800 border-amber-200'
                          : 'bg-sky-100 text-sky-700 border-sky-200'
                    }`}
                  >
                    {selectedFinding.severity}
                  </span>
                  <span className="font-bold text-[#0F172A]">
                    {detectorTypeLabel(selectedFinding.type)}
                  </span>
                  <span className="font-mono text-slate-400">&rarr; {selectedFinding.placeholder}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedFindingId(null)}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  Close
                </button>
              </div>
              <p className="text-slate-600">{selectedFinding.reason}</p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleMaskOne(selectedFinding)}
                  className="px-3 py-1 rounded-full bg-[#183A63] hover:bg-[#0F172A] text-white font-semibold cursor-pointer"
                >
                  Mask as {selectedFinding.placeholder}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIgnoredValues((prev) => new Set(prev).add(selectedFinding.value));
                    setSelectedFindingId(null);
                  }}
                  className="px-3 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                >
                  Ignore
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIgnoredTypes((prev) => new Set(prev).add(selectedFinding.type));
                    setSelectedFindingId(null);
                  }}
                  className="px-3 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                >
                  Ignore all {detectorTypeLabel(selectedFinding.type)}
                </button>
              </div>
            </div>
          )}

          {(ignoredTypes.size > 0 || ignoredValues.size > 0) && (
            <div className="mt-2 text-xs text-slate-500 flex items-center gap-2">
              <span>
                Ignoring {ignoredTypes.size} type(s) and {ignoredValues.size} value(s).
              </span>
              <button
                type="button"
                onClick={() => {
                  setIgnoredTypes(new Set());
                  setIgnoredValues(new Set());
                }}
                className="text-[#3E9B8A] font-semibold hover:underline cursor-pointer"
              >
                Reset ignores
              </button>
            </div>
          )}
        </div>

        {/* Right: Detected Sensitive Items List */}
        <div className="lg:col-span-5 flex flex-col">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2 flex items-center justify-between">
            <span>Detected Sensitive Items</span>
            <span className="text-[11px] font-normal text-slate-400">Rules + Luhn + JWT</span>
          </div>

          <div className="flex-1 rounded-2xl border border-slate-200 bg-slate-50/40 p-3.5 space-y-2.5 max-h-[300px] overflow-y-auto">
            {findings.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-8 px-4 text-slate-400">
                <CheckCircle2 className="w-8 h-8 text-[#57B8A6] mb-2" aria-hidden="true" />
                <p className="text-xs font-semibold text-slate-600">
                  No patterned leaks found in current text
                </p>
                <p className="text-[11px] mt-1">
                  Try one of the sample buttons above or paste your own text.
                </p>
              </div>
            ) : (
              findings.map((f) => {
                const badgeColors =
                  f.severity === 'critical'
                    ? 'bg-rose-100 text-rose-700 border-rose-200'
                    : f.severity === 'high'
                      ? 'bg-amber-100 text-amber-800 border-amber-200'
                      : 'bg-sky-100 text-sky-700 border-sky-200';
                const isSelected = selectedFindingId === f.id;
                return (
                  <div
                    key={f.id}
                    className={`p-3 rounded-xl bg-white border shadow-xs flex items-start justify-between gap-2.5 transition-colors ${
                      isSelected ? 'border-[#57B8A6] ring-1 ring-[#57B8A6]' : 'border-slate-200/90'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedFindingId(isSelected ? null : f.id)}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${badgeColors}`}
                        >
                          {f.severity}
                        </span>
                        <span className="text-xs font-semibold text-slate-800 truncate">
                          {detectorTypeLabel(f.type)}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 truncate">{f.value}</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleMaskOne(f)}
                      className="shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 hover:bg-[#183A63] text-slate-700 hover:text-white transition-colors cursor-pointer"
                    >
                      Mask
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Reversible Local Restore Drawer */}
      {showRestoreDrawer && (
        <section
          aria-label="Restore placeholders panel"
          className="p-4 rounded-2xl bg-[#E8F7F4]/70 border border-[#57B8A6]/40 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#183A63]">
              Reversible Local Restore ({maskMap.size} placeholder(s) held in memory only)
            </span>
            <span className="text-[11px] text-slate-600">
              Paste an AI reply below—or leave blank to preview restoring your current masked draft
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <textarea
              value={replyInput}
              onChange={(e) => setReplyInput(e.target.value)}
              rows={3}
              aria-label="Paste AI reply containing placeholders"
              placeholder="Paste an AI reply with [EMAIL_1], [KEY_2]... (optional)"
              className="w-full rounded-xl bg-white border border-slate-200 p-3 font-mono text-xs text-slate-800 placeholder:text-slate-400"
            />
            <div className="rounded-xl bg-white border border-slate-200/90 p-3 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-500 font-semibold">
                  Restored locally ({restoredOutput.restoredCount} replaced)
                </span>
                <button
                  type="button"
                  disabled={!restoredOutput.restoredText}
                  onClick={async () => {
                    await navigator.clipboard.writeText(restoredOutput.restoredText);
                    setCopiedRestored(true);
                    setTimeout(() => setCopiedRestored(false), 1800);
                  }}
                  className="text-[#183A63] font-semibold hover:underline disabled:opacity-40 cursor-pointer"
                >
                  {copiedRestored ? 'Copied!' : 'Copy restored'}
                </button>
              </div>
              <p className="font-mono text-xs text-slate-800 whitespace-pre-wrap break-words max-h-24 overflow-y-auto">
                {maskMap.size === 0
                  ? 'Click "Mask All" first—then VIGIL shows how placeholders turn back into original values locally.'
                  : restoredOutput.restoredText}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Practice Chat */}
      <PracticeChat maskMap={maskMap} onUpdateMaskMap={setMaskMap} draftFromGuard={text} />

      <p className="text-xs text-slate-500 flex items-center gap-1.5">
        <Info className="w-4 h-4 text-[#57B8A6] shrink-0" aria-hidden="true" />
        <span>
          Honest note: Pattern &amp; entropy checks reduce accidental leaks before sending—always
          review sensitive payloads before sharing.
        </span>
      </p>
    </div>
  );
}
