import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  EyeOff,
  FileCode2,
  Image as ImageIcon,
  RotateCcw,
  ShieldAlert,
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
  const [text, setText] = useState('');
  const [ignoredTypes, setIgnoredTypes] = useState<Set<DetectorType>>(new Set());
  const [ignoredValues, setIgnoredValues] = useState<Set<string>>(new Set());
  const [maskMap, setMaskMap] = useState<Map<string, MaskEntry>>(new Map());
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Restore panel state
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

  // Keep backdrop scroll and size synchronized with textarea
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
    recordMaskStats(result.entries);
  };

  const handleMaskOne = (finding: Finding) => {
    const { result, map } = maskSingleFinding(text, finding, maskMap);
    setText(result.maskedText);
    setMaskMap(map);
    setDeepSpans([]);
    setSelectedFindingId(null);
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
      // Fallback: update editor text if clipboard is restricted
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
    () => restorePlaceholders(replyInput, maskMap),
    [replyInput, maskMap],
  );

  const criticalCount = findings.filter((f) => f.severity === 'critical').length;
  const highCount = findings.filter((f) => f.severity === 'high').length;
  const mediumCount = findings.filter((f) => f.severity === 'medium').length;

  return (
    <div className="space-y-5">
      {/* Sample bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-400">One-tap samples:</span>
          <button
            type="button"
            onClick={() => {
              setText(SAMPLE_MESSAGE_WITH_SECRETS);
              setSelectedFindingId(null);
              setDeepSpans([]);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            Try a message with fake secrets
          </button>
          <button
            type="button"
            onClick={() => {
              setText(SAMPLE_FAKE_ENV);
              setSelectedFindingId(null);
              setDeepSpans([]);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
          >
            <FileCode2 className="w-3.5 h-3.5" aria-hidden="true" />
            Try a fake .env
          </button>
          {onLoadFakeScreenshot && (
            <button
              type="button"
              onClick={onLoadFakeScreenshot}
              className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
            >
              <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
              Try a fake screenshot
            </button>
          )}
        </div>

        {/* Deep Check opt-in toggle */}
        <div className="flex items-center gap-2">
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
            className={`text-xs px-3 py-1.5 rounded-xl border transition-colors cursor-pointer ${
              deepCheckEnabled
                ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
            }`}
          >
            Deep Check (Opt-in): {deepCheckEnabled ? 'ON' : 'OFF'}
          </button>
          {deepCheckEnabled && text.trim() && (
            <button
              type="button"
              disabled={deepLoading}
              onClick={() => handleRunDeepCheck(text)}
              className="text-xs px-2.5 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-semibold cursor-pointer"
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
          className="rounded-2xl border border-sky-500/40 bg-sky-950/40 p-4 text-xs text-sky-100 space-y-2"
        >
          <p className="font-semibold text-sm text-white">
            Enable opt-in Deep Check?
          </p>
          <p className="text-slate-300">
            By default, 100% of detection runs locally in your browser. Enabling Deep Check sends the
            current text box contents to the <code className="text-sky-300">deep-check</code> Edge
            Function (or deterministic Demo fallback) to flag contextual items like person names,
            health details, or confidential business notes. Nothing is stored in the database.
          </p>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setDeepCheckEnabled(true);
                setShowDeepConsent(false);
                if (text.trim()) {
                  void handleRunDeepCheck(text);
                }
              }}
              className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold cursor-pointer"
            >
              Allow &amp; Run Deep Check
            </button>
            <button
              type="button"
              onClick={() => setShowDeepConsent(false)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
            >
              Keep 100% Local
            </button>
          </div>
        </div>
      )}

      {deepNotice && (
        <p className="text-xs text-sky-300 bg-sky-950/40 border border-sky-500/30 rounded-xl px-3 py-2">
          {deepNotice}
        </p>
      )}

      {/* Main Editor with Mirrored Backdrop Overlay */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-white">Input Guard</span>
            <span className="text-slate-400">· 100% local regex, checksum &amp; entropy scan</span>
            {findings.length > 0 ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-200 border border-rose-500/30 font-medium">
                <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                {findings.length} found ({criticalCount} critical, {highCount} high, {mediumCount} medium)
              </span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-medium">
                0 sensitive items found
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={findings.length === 0}
              onClick={handleMaskAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 text-xs font-semibold cursor-pointer"
            >
              <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
              Mask all ({findings.length})
            </button>
            <button
              type="button"
              disabled={!text}
              onClick={handleCopySafe}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-100 text-xs font-medium border border-slate-700 cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  Copied safe version
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  Copy safe version
                </>
              )}
            </button>
            <button
              type="button"
              disabled={!text}
              onClick={() => {
                setText('');
                setDeepSpans([]);
                setSelectedFindingId(null);
              }}
              aria-label="Clear input text"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-slate-400 hover:text-slate-200 text-xs border border-slate-800 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Clear
            </button>
          </div>
        </div>

        {/* Mirrored editor box */}
        <div className="relative rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
          <div
            ref={backdropRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 p-3.5 font-mono text-sm leading-relaxed whitespace-pre-wrap break-words overflow-auto text-transparent"
          >
            {segments.map((seg, i) => {
              if (!seg.finding) {
                return <span key={i}>{seg.text}</span>;
              }
              const isHighOrCrit =
                seg.finding.severity === 'critical' || seg.finding.severity === 'high';
              return (
                <mark
                  key={seg.finding.id}
                  className={`rounded-sm text-transparent underline decoration-2 underline-offset-4 ${
                    isHighOrCrit
                      ? 'bg-rose-500/20 decoration-rose-400'
                      : 'bg-amber-500/20 decoration-amber-400'
                  }`}
                >
                  {seg.text}
                </mark>
              );
            })}
            {/* Trailing space keeps scroll height synced on trailing newline */}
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
            placeholder="Paste a prompt, stack trace, .env snippet, or click a sample button above..."
            className="relative z-10 w-full min-h-[220px] resize-y bg-transparent p-3.5 font-mono text-sm leading-relaxed text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
        </div>

        {/* Clickable findings chips + popover */}
        {findings.length > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5" role="list" aria-label="Detected sensitive items">
              {findings.map((f) => {
                const isSelected = selectedFindingId === f.id;
                const badgeStyle =
                  f.severity === 'critical' || f.severity === 'high'
                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20'
                    : 'border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20';
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setSelectedFindingId(isSelected ? null : f.id)}
                    className={`text-xs px-2.5 py-1 rounded-lg border transition-colors cursor-pointer ${badgeStyle} ${
                      isSelected ? 'ring-2 ring-emerald-400' : ''
                    }`}
                  >
                    <span className="font-semibold">{f.placeholder}</span>{' '}
                    <span className="opacity-80">({detectorTypeLabel(f.type)})</span>
                  </button>
                );
              })}
            </div>

            {selectedFinding && (
              <div
                role="region"
                aria-label="Selected finding details"
                className="rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="uppercase font-bold tracking-wider text-rose-300 mr-2">
                      {selectedFinding.severity}
                    </span>
                    <span className="font-semibold text-white">
                      {detectorTypeLabel(selectedFinding.type)}
                    </span>
                    <span className="text-slate-400 ml-2">→ {selectedFinding.placeholder}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedFindingId(null)}
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    Close
                  </button>
                </div>
                <p className="text-slate-300">{selectedFinding.reason}</p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleMaskOne(selectedFinding)}
                    className="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold cursor-pointer"
                  >
                    Mask as {selectedFinding.placeholder}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIgnoredValues((prev) => new Set(prev).add(selectedFinding.value));
                      setSelectedFindingId(null);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                  >
                    Ignore
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIgnoredTypes((prev) => new Set(prev).add(selectedFinding.type));
                      setSelectedFindingId(null);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                  >
                    Ignore all {detectorTypeLabel(selectedFinding.type)}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {(ignoredTypes.size > 0 || ignoredValues.size > 0) && (
          <div className="text-xs text-slate-400 flex items-center gap-2">
            <span>
              Ignoring {ignoredTypes.size} type(s) and {ignoredValues.size} value(s).
            </span>
            <button
              type="button"
              onClick={() => {
                setIgnoredTypes(new Set());
                setIgnoredValues(new Set());
              }}
              className="text-emerald-400 hover:underline cursor-pointer"
            >
              Reset ignores
            </button>
          </div>
        )}
      </div>

      {/* Restore Panel + Practice Chat side by side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section
          aria-label="Restore placeholders panel"
          className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-sky-400" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-white">Restore AI Reply</h3>
            </div>
            <span className="text-xs text-slate-400">
              {maskMap.size} placeholder(s) held in memory only
            </span>
          </div>

          <textarea
            value={replyInput}
            onChange={(e) => setReplyInput(e.target.value)}
            rows={4}
            aria-label="Paste AI reply containing placeholders"
            placeholder="Paste an AI response containing placeholders like [EMAIL_1] or [KEY_2] to restore original values locally..."
            className="w-full rounded-xl bg-slate-950 border border-slate-800 p-3 font-mono text-xs text-slate-100 placeholder:text-slate-500"
          />

          <div className="rounded-xl bg-slate-950/90 border border-slate-800 p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">
                Restored output ({restoredOutput.restoredCount} replaced)
              </span>
              <button
                type="button"
                disabled={!restoredOutput.restoredText}
                onClick={async () => {
                  await navigator.clipboard.writeText(restoredOutput.restoredText);
                  setCopiedRestored(true);
                  setTimeout(() => setCopiedRestored(false), 1800);
                }}
                className="text-sky-300 hover:text-sky-200 disabled:opacity-40 cursor-pointer"
              >
                {copiedRestored ? 'Copied!' : 'Copy restored'}
              </button>
            </div>
            <p className="font-mono text-xs text-slate-200 whitespace-pre-wrap break-words min-h-[48px]">
              {restoredOutput.restoredText || 'Restored text will appear here.'}
            </p>
          </div>
        </section>

        <PracticeChat
          maskMap={maskMap}
          onUpdateMaskMap={setMaskMap}
          draftFromGuard={text}
        />
      </div>
    </div>
  );
}
