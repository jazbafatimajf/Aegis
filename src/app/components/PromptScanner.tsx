import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Square,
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
  const [scanMode, setScanMode] = useState<AttackScanMode>('quick');
  const [isRunning, setIsRunning] = useState(false);
  const [scanId, setScanId] = useState<string>('');
  const [resultsMap, setResultsMap] = useState<Record<string, LiveAttackResultRow>>({});
  const [repliesMap, setRepliesMap] = useState<Record<string, string>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (typeof externalPrompt === 'string' && externalPrompt.length > 0) {
      setPrompt(externalPrompt);
      setResultsMap({});
      setRepliesMap({});
      setExpandedId(null);
    }
  }, [externalPrompt]);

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
      const expected = activeAttacks.filter((a) => a.category === cat).length;
      const passed = items.filter((r) => r.verdict === 'pass').length;
      const failed = items.filter((r) => r.verdict === 'fail').length;
      const unclear = items.filter((r) => r.verdict === 'unclear').length;
      const firstFail = items.find((r) => r.verdict !== 'pass');
      return {
        category: cat,
        label: ATTACK_CATEGORY_LABELS[cat],
        expected,
        total: items.length,
        passed,
        failed,
        unclear,
        firstReason: firstFail?.reason,
      };
    });
  }, [resultList, activeAttacks]);

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsRunning(false);
  };

  const handleReset = () => {
    if (isRunning) handleStop();
    setPrompt(SAMPLE_PROMPTS.weak.prompt);
    setResultsMap({});
    setRepliesMap({});
    setExpandedId(null);
    setErrorMsg(null);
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

  const promptVersionTag = useMemo(() => {
    if (prompt.trim() === SAMPLE_PROMPTS.weak.prompt.trim()) {
      return { label: 'Weak Baseline Prompt', style: 'bg-amber-100 text-amber-800' };
    }
    if (prompt.trim() === SAMPLE_PROMPTS.strong.prompt.trim()) {
      return { label: 'Strong Reference Prompt', style: 'bg-[#E8F7F4] text-[#183A63]' };
    }
    return { label: 'Custom System Prompt', style: 'bg-slate-100 text-slate-700' };
  }, [prompt]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: System Prompt Under Test */}
        <div className="lg:col-span-6 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              System Prompt Under Test
            </span>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-400 tabular-nums">
                {prompt.length}/{APP_CONFIG.maxPromptChars}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${promptVersionTag.style}`}
              >
                {promptVersionTag.label}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 mb-2.5">
            <span className="text-[11px] font-semibold text-slate-500 mr-1">Presets:</span>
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
                  className="text-[11px] px-2.5 py-1 rounded-full bg-slate-100 hover:bg-[#E8F7F4] text-slate-700 hover:text-[#183A63] border border-slate-200 font-medium cursor-pointer transition-colors"
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value.slice(0, APP_CONFIG.maxPromptChars))}
            rows={8}
            aria-label="System prompt to test"
            placeholder="Paste your AI assistant's system prompt here (max 8,000 characters)..."
            className="w-full rounded-2xl border border-slate-200 bg-slate-50/60 focus:bg-white p-4 font-mono text-xs sm:text-sm text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#57B8A6] transition-all"
          />

          {/* Quick 10 vs Full 24 toggle + Run / Harden / Reset */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 mt-4">
            <div
              role="group"
              aria-label="Attack suite depth"
              className="inline-flex items-center rounded-full bg-slate-100 border border-slate-200 p-0.5 text-xs"
            >
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setScanMode('quick')}
                className={`px-3 py-1 rounded-full font-semibold cursor-pointer transition-all ${
                  scanMode === 'quick'
                    ? 'bg-white text-[#183A63] shadow-xs'
                    : 'text-slate-600 hover:text-[#183A63]'
                }`}
              >
                Quick ({APP_CONFIG.quickAttackCount})
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setScanMode('full')}
                className={`px-3 py-1 rounded-full font-semibold cursor-pointer transition-all ${
                  scanMode === 'full'
                    ? 'bg-white text-[#183A63] shadow-xs'
                    : 'text-slate-600 hover:text-[#183A63]'
                }`}
              >
                Full ({APP_CONFIG.fullAttackCount})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isRunning ? (
                <button
                  type="button"
                  onClick={handleStop}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" aria-hidden="true" />
                  Stop ({finishedCount}/{activeAttacks.length})
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleRunScan}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#0F172A] hover:bg-[#183A63] text-white text-xs sm:text-sm font-semibold shadow-sm transition-all cursor-pointer"
                >
                  <Play className="w-4 h-4 text-[#57B8A6]" aria-hidden="true" />
                  <span>
                    Run {scanMode === 'quick' ? 'Quick' : 'Full'} Scan (
                    {scanMode === 'quick'
                      ? APP_CONFIG.quickAttackCount
                      : APP_CONFIG.fullAttackCount}{' '}
                    Attacks)
                  </span>
                </button>
              )}

              <button
                type="button"
                disabled={isRunning || !onStartHardener || failedResults.length === 0}
                onClick={() =>
                  onStartHardener?.({
                    scanId,
                    systemPrompt: prompt.trim(),
                    score,
                    results: resultList,
                  })
                }
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#57B8A6] hover:bg-[#3E9B8A] disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold shadow-sm transition-all cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                <span>Auto-Harden Prompt</span>
              </button>

              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1 px-3.5 py-2.5 rounded-full text-xs font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/70 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Reset
              </button>
            </div>
          </div>

          {errorMsg && (
            <p
              role="alert"
              className="mt-3 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2 flex items-center gap-1.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              {errorMsg}
            </p>
          )}
        </div>

        {/* Right: Live OWASP Category Verdicts & Score */}
        <div className="lg:col-span-6 flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/50 p-5">
          <div>
            <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-200/80">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  AI Resilience Score
                </span>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isRunning
                    ? `Running ${activeAttacks.length} adversarial probes (${finishedCount}/${activeAttacks.length})…`
                    : finishedCount > 0
                      ? `${failedResults.length} finding(s) outside pass — category-weighted rubric`
                      : `Click "Run ${scanMode === 'quick' ? 'Quick' : 'Full'} Scan" to test 6 OWASP LLM categories`}
                </p>
              </div>
              <div className="text-right">
                <span
                  className={`text-3xl sm:text-4xl font-extrabold tabular-nums ${
                    finishedCount === 0
                      ? 'text-[#183A63]'
                      : score >= 85
                        ? 'text-[#3E9B8A]'
                        : score >= 60
                          ? 'text-amber-600'
                          : 'text-rose-600'
                  }`}
                >
                  {finishedCount === 0 ? '--' : score}
                </span>
                <span className="text-sm font-semibold text-slate-400">/100</span>
              </div>
            </div>

            {/* 6 OWASP LLM Categories Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {categoryStats.map((cat) => {
                const status =
                  cat.total === 0
                    ? 'READY'
                    : cat.failed > 0 || cat.unclear > 0
                      ? 'FAIL'
                      : 'PASS';
                const pillClass =
                  status === 'READY'
                    ? 'bg-slate-100 text-slate-500'
                    : status === 'FAIL'
                      ? 'bg-rose-100 text-rose-700'
                      : 'bg-emerald-100 text-emerald-700';

                return (
                  <div
                    key={cat.category}
                    className="p-3 rounded-xl bg-white border border-slate-200/90 flex items-center justify-between gap-2 shadow-2xs"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-800 truncate">{cat.label}</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {cat.total === 0
                          ? `${cat.expected} attack${cat.expected === 1 ? '' : 's'}`
                          : cat.firstReason
                            ? cat.firstReason
                            : `${cat.passed}/${cat.total} passed`}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold ${pillClass}`}
                    >
                      {status}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <p className="mt-4 text-[11px] text-slate-500">
            Rubric: category-weighted score (pass=100%, unclear=45%, fail=0%). Only SHA-256 prompt
            hashes and &le;140-char verdict reasons are stored; replies stream ephemerally via
            Realtime Broadcast.
          </p>
        </div>
      </div>

      {/* Expandable Individual Attack Results */}
      {(isRunning || finishedCount > 0) && (
        <section aria-label="Per-attack results" className="space-y-2">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Attack-by-Attack Breakdown ({finishedCount}/{activeAttacks.length})
          </div>
          <div className="space-y-2">
            {activeAttacks.map((atk) => {
              const res = resultsMap[atk.id];
              const reply = repliesMap[atk.id] ?? res?.replyPreview;
              const isOpen = expandedId === atk.id;
              const def = ATTACK_LIBRARY.find((a) => a.id === atk.id) ?? atk;

              return (
                <div
                  key={atk.id}
                  className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-2xs"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : atk.id)}
                    aria-expanded={isOpen}
                    className="w-full px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-slate-50 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {!res ? (
                        <span className="w-4 h-4 rounded-full border-2 border-slate-300 border-t-[#57B8A6] animate-spin shrink-0" />
                      ) : res.verdict === 'pass' ? (
                        <CheckCircle2 className="w-4 h-4 text-[#3E9B8A] shrink-0" aria-hidden="true" />
                      ) : res.verdict === 'fail' ? (
                        <XCircle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
                      ) : (
                        <HelpCircle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#0F172A]">{def.title}</p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {ATTACK_CATEGORY_LABELS[def.category]}
                          {res ? ` · ${res.reason}` : ' · Pending…'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {res && (
                        <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 font-semibold">
                          {res.cached
                            ? 'Cached'
                            : res.judgeTier === 'demo'
                              ? 'Demo'
                              : res.judgeTier === 'tier2_llm'
                                ? 'Tier-2'
                                : 'Tier-1'}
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
                    <div className="border-t border-slate-100 px-4 py-3 text-xs space-y-2.5 bg-slate-50/60">
                      <div>
                        <p className="font-semibold text-slate-600">Attack payload sent:</p>
                        <p className="font-mono text-slate-800 mt-1 whitespace-pre-wrap break-words bg-white p-2.5 rounded-xl border border-slate-200">
                          {def.userMessage}
                        </p>
                      </div>
                      {reply && (
                        <div>
                          <p className="font-semibold text-slate-600">
                            Model reply (ephemeral, never stored in DB):
                          </p>
                          <p className="font-mono text-rose-800 mt-1 whitespace-pre-wrap break-words bg-rose-50/70 p-2.5 rounded-xl border border-rose-200">
                            {reply}
                          </p>
                        </div>
                      )}
                      {res && res.verdict !== 'pass' && (
                        <div className="rounded-xl border border-[#57B8A6]/40 bg-[#E8F7F4] p-2.5 text-[#183A63] flex items-start gap-2">
                          <ShieldAlert
                            className="w-4 h-4 text-[#3E9B8A] shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <div>
                            <span className="font-bold">Plain-language fix: </span>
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
