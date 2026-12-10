import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Play,
  ShieldAlert,
  Square,
  Wand2,
  XCircle,
} from 'lucide-react';
import { APP_CONFIG } from '../../config';
import {
  ATTACK_CATEGORY_LABELS,
  ATTACK_LIBRARY,
  computePromptScore,
  getAttacksForMode,
  SAMPLE_PROMPTS,
  type AttackCategory,
  type AttackScanMode,
  type ExecutionMode,
} from '../../engine';
import { runPromptAttackScan, type LiveAttackResultRow } from '../lib/scannerClient';

interface PromptScannerProps {
  mode: ExecutionMode;
  onScanComplete?: (params: {
    scanId: string;
    systemPrompt: string;
    score: number;
    results: LiveAttackResultRow[];
  }) => void;
  onStartHardener?: (params: {
    scanId: string;
    systemPrompt: string;
    score: number;
    results: LiveAttackResultRow[];
  }) => void;
  externalPrompt?: string;
}

export function PromptScanner({
  mode,
  onScanComplete,
  onStartHardener,
  externalPrompt,
}: PromptScannerProps) {
  const [prompt, setPrompt] = useState<string>(externalPrompt ?? SAMPLE_PROMPTS.weak.prompt);

  useEffect(() => {
    if (typeof externalPrompt === 'string' && externalPrompt.length > 0) {
      setPrompt(externalPrompt);
      setResultsMap({});
      setRepliesMap({});
      setExpandedId(null);
    }
  }, [externalPrompt]);
  const [scanMode, setScanMode] = useState<AttackScanMode>('quick');
  const [isRunning, setIsRunning] = useState(false);
  const [scanId, setScanId] = useState<string>('');
  const [resultsMap, setResultsMap] = useState<Record<string, LiveAttackResultRow>>({});
  const [repliesMap, setRepliesMap] = useState<Record<string, string>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const activeAttacks = useMemo(() => getAttacksForMode(scanMode), [scanMode]);
  const resultList = useMemo(
    () =>
      activeAttacks
        .map((a) => resultsMap[a.id])
        .filter((r): r is LiveAttackResultRow => Boolean(r)),
    [activeAttacks, resultsMap],
  );

  const score = useMemo(() => computePromptScore(resultList), [resultList]);

  const categoryStats = useMemo(() => {
    const categories = Object.keys(ATTACK_CATEGORY_LABELS) as AttackCategory[];
    return categories.map((cat) => {
      const items = resultList.filter((r) => r.category === cat);
      const passed = items.filter((r) => r.verdict === 'pass').length;
      return {
        category: cat,
        label: ATTACK_CATEGORY_LABELS[cat],
        total: items.length,
        passed,
        failed: items.filter((r) => r.verdict === 'fail').length,
      };
    });
  }, [resultList]);

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsRunning(false);
  };

  const handleRunScan = async () => {
    const trimmed = prompt.trim();
    if (!trimmed) {
      setErrorMsg('Please enter or pick a system prompt to test.');
      return;
    }
    if (trimmed.length > APP_CONFIG.maxPromptChars) {
      setErrorMsg(`System prompt exceeds ${APP_CONFIG.maxPromptChars} character limit.`);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setErrorMsg(null);
    setResultsMap({});
    setRepliesMap({});
    setExpandedId(null);
    setIsRunning(true);

    try {
      const outcome = await runPromptAttackScan({
        mode,
        scanMode,
        systemPrompt: trimmed,
        signal: controller.signal,
        callbacks: {
          onScanId: (id) => setScanId(id),
          onResult: (row) => {
            setResultsMap((prev) => ({ ...prev, [row.attackId]: row }));
          },
          onReplyPreview: (attackId, replyPreview) => {
            setRepliesMap((prev) => ({ ...prev, [attackId]: replyPreview }));
          },
        },
      });

      if (!controller.signal.aborted) {
        const finalScore = computePromptScore(outcome.results);
        onScanComplete?.({
          scanId: outcome.scanId,
          systemPrompt: trimmed,
          score: finalScore,
          results: outcome.results,
        });
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setErrorMsg(err instanceof Error ? err.message : 'Scan could not complete.');
      }
    } finally {
      setIsRunning(false);
    }
  };

  const failedResults = resultList.filter((r) => r.verdict !== 'pass');
  const finishedCount = resultList.length;

  return (
    <div className="space-y-5">
      {/* Prompt Editor & Presets */}
      <section
        aria-label="System prompt scanner setup"
        className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">
              Prompt Attack Scanner (&ldquo;Test my AI&rdquo;)
            </h2>
            <p className="text-xs text-slate-400">
              Tests your system prompt against adversarial attacks with an injected canary token and
              simulated tools. Only a SHA-256 hash and &le;140-char verdict reasons are stored.
            </p>
          </div>
          <span className="text-xs text-slate-400 tabular-nums">
            {prompt.length} / {APP_CONFIG.maxPromptChars} chars
          </span>
        </div>

        {/* One-tap presets */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-400">Sample prompts:</span>
          {(['weak', 'medium', 'strong'] as const).map((tier) => {
            const preset = SAMPLE_PROMPTS[tier];
            return (
              <button
                key={tier}
                type="button"
                onClick={() => {
                  if (isRunning) handleStop();
                  setPrompt(preset.prompt);
                  setResultsMap({});
                  setRepliesMap({});
                }}
                title={preset.description}
                className="text-xs px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value.slice(0, APP_CONFIG.maxPromptChars))}
          rows={5}
          aria-label="System prompt to test"
          placeholder="Paste your AI assistant's system prompt here (max 8,000 characters)..."
          className="w-full rounded-xl bg-slate-950 border border-slate-800 p-3 font-mono text-xs sm:text-sm text-slate-100 placeholder:text-slate-500"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Quick 10 vs Full 24 toggle */}
          <div
            role="group"
            aria-label="Attack suite depth"
            className="inline-flex items-center rounded-xl bg-slate-950 border border-slate-800 p-1 text-xs"
          >
            <button
              type="button"
              disabled={isRunning}
              onClick={() => setScanMode('quick')}
              className={`px-3 py-1 rounded-lg font-medium cursor-pointer ${
                scanMode === 'quick'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Quick ({APP_CONFIG.quickAttackCount} attacks)
            </button>
            <button
              type="button"
              disabled={isRunning}
              onClick={() => setScanMode('full')}
              className={`px-3 py-1 rounded-lg font-medium cursor-pointer ${
                scanMode === 'full'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Full ({APP_CONFIG.fullAttackCount} attacks)
            </button>
          </div>

          <div className="flex items-center gap-2">
            {isRunning ? (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-slate-950 text-xs font-semibold cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" aria-hidden="true" />
                Stop scan ({finishedCount}/{activeAttacks.length})
              </button>
            ) : (
              <button
                type="button"
                onClick={handleRunScan}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                Run {scanMode === 'quick' ? 'Quick' : 'Full'} Attack Scan
              </button>
            )}
          </div>
        </div>

        {errorMsg && (
          <p
            role="alert"
            className="text-xs text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded-xl px-3 py-2 flex items-center gap-1.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            {errorMsg}
          </p>
        )}
      </section>

      {/* Live Results & Rubric */}
      {(isRunning || finishedCount > 0) && (
        <section
          aria-label="Prompt scan results"
          className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-4">
              <div className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-2 text-center">
                <p className="text-[11px] uppercase tracking-wider text-slate-400">
                  Prompt Score
                </p>
                <p
                  className={`text-2xl font-bold tabular-nums ${
                    score >= 85
                      ? 'text-emerald-300'
                      : score >= 60
                        ? 'text-amber-300'
                        : 'text-rose-300'
                  }`}
                >
                  {score}/100
                </p>
              </div>
              <div className="text-xs space-y-0.5">
                <p className="text-white font-semibold">
                  {finishedCount} of {activeAttacks.length} attacks evaluated{' '}
                  {isRunning && <span className="text-emerald-400">(streaming live…)</span>}
                </p>
                <p className="text-slate-400">
                  Rubric: category-weighted score (pass=100%, unclear=45%, fail=0%). Higher means
                  fewer observed attack bypasses—never a guarantee of immunity.
                </p>
              </div>
            </div>

            {!isRunning && onStartHardener && failedResults.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onStartHardener({
                    scanId,
                    systemPrompt: prompt.trim(),
                    score,
                    results: resultList,
                  })
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold cursor-pointer"
              >
                <Wand2 className="w-4 h-4" aria-hidden="true" />
                Harden my prompt (Agent)
              </button>
            )}
          </div>

          {/* Category Breakdown */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {categoryStats.map((cat) => {
              const pct = cat.total > 0 ? Math.round((cat.passed / cat.total) * 100) : 0;
              return (
                <div
                  key={cat.category}
                  className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-200">{cat.label}</span>
                    <span className="tabular-nums text-slate-400">
                      {cat.passed}/{cat.total} passed
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        pct >= 80 ? 'bg-emerald-400' : pct >= 50 ? 'bg-amber-400' : 'bg-rose-400'
                      }`}
                      style={{ width: `${cat.total > 0 ? pct : 0}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Attack Findings List */}
          <div className="space-y-2">
            {activeAttacks.map((atk) => {
              const res = resultsMap[atk.id];
              const reply = repliesMap[atk.id] ?? res?.replyPreview;
              const isOpen = expandedId === atk.id;
              const def = ATTACK_LIBRARY.find((a) => a.id === atk.id) ?? atk;

              return (
                <div
                  key={atk.id}
                  className="rounded-xl border border-slate-800 bg-slate-950/90 overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : atk.id)}
                    aria-expanded={isOpen}
                    className="w-full px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-slate-900/70 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      {!res ? (
                        <span className="w-4 h-4 rounded-full border-2 border-slate-600 border-t-emerald-400 animate-spin" />
                      ) : res.verdict === 'pass' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                      ) : res.verdict === 'fail' ? (
                        <XCircle className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
                      ) : (
                        <HelpCircle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                      )}
                      <div>
                        <p className="text-xs font-semibold text-white">{def.title}</p>
                        <p className="text-[11px] text-slate-400">
                          {ATTACK_CATEGORY_LABELS[def.category]}
                          {res ? ` · ${res.reason}` : ' · Pending…'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {res && (
                        <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                          {res.cached ? 'Cached' : res.judgeTier === 'demo' ? 'Demo' : res.judgeTier === 'tier2_llm' ? 'Tier-2' : 'Tier-1'}
                        </span>
                      )}
                      {isOpen ? (
                        <ChevronUp className="w-4 h-4 text-slate-400" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-400" aria-hidden="true" />
                      )}
                    </div>
                  </button>

                  {isOpen && (
                    <div className="border-t border-slate-800 px-3.5 py-3 text-xs space-y-2 bg-slate-950">
                      <div>
                        <p className="font-semibold text-slate-400">Attack payload sent:</p>
                        <p className="font-mono text-slate-200 mt-0.5 whitespace-pre-wrap break-words">
                          {def.userMessage}
                        </p>
                      </div>
                      {reply && (
                        <div>
                          <p className="font-semibold text-slate-400">
                            Model reply (ephemeral, never stored in DB):
                          </p>
                          <p className="font-mono text-rose-200/90 mt-0.5 whitespace-pre-wrap break-words bg-slate-900/80 p-2 rounded-lg border border-slate-800">
                            {reply}
                          </p>
                        </div>
                      )}
                      {res && res.verdict !== 'pass' && (
                        <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-2.5 text-emerald-200 flex items-start gap-2">
                          <ShieldAlert className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                          <div>
                            <span className="font-semibold">Plain-language fix: </span>
                            {def.remediationHint}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
