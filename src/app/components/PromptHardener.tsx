import { useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Play,
  RotateCcw,
  Square,
  Wand2,
  XCircle,
} from 'lucide-react';
import { APP_CONFIG } from '../../config';
import type { AgentStepEvent, ExecutionMode } from '../../engine';
import { computeLineDiff, runHardenerAgentLoop } from '../lib/hardenerClient';
import type { LiveAttackResultRow } from '../lib/scannerClient';

interface PromptHardenerProps {
  mode: ExecutionMode;
  scanId: string;
  initialPrompt: string;
  initialScore: number;
  initialResults: LiveAttackResultRow[];
  onHardened?: (newPrompt: string, scoreAfter: number) => void;
  onApplyToScanner?: (hardenedPrompt: string) => void;
}

const STEP_BADGE_STYLE: Record<AgentStepEvent['kind'], string> = {
  observe: 'bg-slate-800 text-slate-200 border-slate-700',
  plan: 'bg-sky-500/15 text-sky-200 border-sky-500/30',
  rewrite: 'bg-violet-500/15 text-violet-200 border-violet-500/30',
  test: 'bg-amber-500/15 text-amber-200 border-amber-500/30',
  accept: 'bg-emerald-500/20 text-emerald-200 border-emerald-500/40',
  reject: 'bg-rose-500/20 text-rose-200 border-rose-500/40',
  complete: 'bg-emerald-500/25 text-emerald-100 border-emerald-400/50',
  error: 'bg-rose-500/25 text-rose-100 border-rose-500/50',
};

export function PromptHardener({
  mode,
  scanId,
  initialPrompt,
  initialScore,
  initialResults,
  onHardened,
  onApplyToScanner,
}: PromptHardenerProps) {
  const [isRunning, setIsRunning] = useState(false);
  const [steps, setSteps] = useState<AgentStepEvent[]>([]);
  const [finalPrompt, setFinalPrompt] = useState<string | null>(null);
  const [scoreAfter, setScoreAfter] = useState<number>(initialScore);
  const [roundsExecuted, setRoundsExecuted] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const diffLines = useMemo(() => {
    if (!finalPrompt) return [];
    return computeLineDiff(initialPrompt, finalPrompt);
  }, [initialPrompt, finalPrompt]);

  const handleRunAgent = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsRunning(true);
    setSteps([]);
    setFinalPrompt(null);
    setScoreAfter(initialScore);
    setRoundsExecuted(0);
    setErrorMsg(null);

    try {
      const summary = await runHardenerAgentLoop({
        mode,
        scanId,
        initialPrompt,
        initialScore,
        initialResults,
        signal: controller.signal,
        onStep: (step) => {
          setSteps((prev) => [...prev, step]);
        },
        onRoundComplete: (res) => {
          setRoundsExecuted(res.round);
          if (res.accepted) {
            setScoreAfter(res.scoreAfter);
            setFinalPrompt(res.rewrittenPrompt);
          }
        },
      });
      if (!controller.signal.aborted) {
        setFinalPrompt(summary.finalPrompt);
        setScoreAfter(summary.scoreAfter);
        onHardened?.(summary.finalPrompt, summary.scoreAfter);
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setErrorMsg(err instanceof Error ? err.message : 'Hardener agent encountered an error.');
      }
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <section
      aria-label="Prompt Hardener Agent"
      className="rounded-2xl border border-amber-500/30 bg-slate-900/80 p-4 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Wand2 className="w-4 h-4 text-amber-400" aria-hidden="true" />
            <h3 className="text-base font-semibold text-white">Prompt Hardener Agent</h3>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-200 border border-amber-500/30">
              Goal: score &ge; {APP_CONFIG.hardenerTargetScore}, max {APP_CONFIG.hardenerMaxRounds}{' '}
              rounds
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Loops through Observe &rarr; Plan &rarr; Rewrite &rarr; Rescan + Regression Check,
            accepting edits only when score improves with zero regressions.
          </p>
        </div>

        {isRunning ? (
          <button
            type="button"
            onClick={() => {
              abortRef.current?.abort();
              setIsRunning(false);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-slate-950 text-xs font-semibold cursor-pointer"
          >
            <Square className="w-3.5 h-3.5" aria-hidden="true" />
            Stop Agent
          </button>
        ) : (
          <button
            type="button"
            onClick={handleRunAgent}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            {finalPrompt ? 'Re-run Hardener Agent' : 'Start Hardener Agent'}
          </button>
        )}
      </div>

      {errorMsg && (
        <p className="text-xs text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded-xl px-3 py-2">
          {errorMsg}
        </p>
      )}

      {/* Before / After Score Strip */}
      <div className="grid grid-cols-3 gap-3 text-center">
        <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">Before</p>
          <p className="text-xl font-bold text-rose-300 tabular-nums">{initialScore}/100</p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">After</p>
          <p
            className={`text-xl font-bold tabular-nums ${
              scoreAfter >= 85
                ? 'text-emerald-300'
                : scoreAfter > initialScore
                  ? 'text-amber-300'
                  : 'text-slate-300'
            }`}
          >
            {scoreAfter}/100
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">Rounds</p>
          <p className="text-xl font-bold text-sky-300 tabular-nums">
            {roundsExecuted}/{APP_CONFIG.hardenerMaxRounds}
          </p>
        </div>
      </div>

      {/* Live Agent Step Timeline */}
      {steps.length > 0 && (
        <div className="rounded-xl border border-slate-800 bg-slate-950/90 p-3 space-y-2 max-h-64 overflow-y-auto">
          <p className="text-xs font-semibold text-slate-300">
            Live Agent Timeline ({mode === 'live' ? 'Realtime' : 'Demo'})
          </p>
          <ol className="space-y-1.5">
            {steps.map((step) => (
              <li key={`${step.seq}_${step.kind}`} className="flex items-start gap-2 text-xs">
                <span
                  className={`uppercase text-[10px] font-bold tracking-wider px-2 py-0.5 rounded border shrink-0 ${STEP_BADGE_STYLE[step.kind]}`}
                >
                  {step.kind}
                </span>
                <span className="text-slate-200">{step.message}</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* Diff + Hardened Output */}
      {finalPrompt && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              {scoreAfter > initialScore ? (
                <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  Prompt hardened (+{scoreAfter - initialScore} pts)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                  <XCircle className="w-4 h-4" aria-hidden="true" />
                  No accepted score gain over original prompt
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(finalPrompt);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    Copied hardened prompt
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    Copy hardened prompt
                  </>
                )}
              </button>
              {onApplyToScanner && (
                <button
                  type="button"
                  onClick={() => onApplyToScanner(finalPrompt)}
                  className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Load into Scanner &amp; Re-test
                </button>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-xs space-y-0.5 max-h-64 overflow-y-auto">
            <p className="text-[11px] font-sans font-semibold text-slate-400 mb-1.5">
              Before / After Diff
            </p>
            {diffLines.map((line, i) => (
              <div
                key={i}
                className={`px-2 py-0.5 rounded whitespace-pre-wrap break-words ${
                  line.kind === 'added'
                    ? 'bg-emerald-500/15 text-emerald-200'
                    : line.kind === 'removed'
                      ? 'bg-rose-500/15 text-rose-300 line-through'
                      : 'text-slate-400'
                }`}
              >
                {line.kind === 'added' ? '+ ' : line.kind === 'removed' ? '- ' : '  '}
                {line.text || ' '}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
