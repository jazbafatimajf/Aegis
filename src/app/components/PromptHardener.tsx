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
  observe: 'bg-slate-100 text-slate-700 border-slate-200',
  plan: 'bg-sky-50 text-sky-800 border-sky-200',
  rewrite: 'bg-violet-50 text-violet-800 border-violet-200',
  test: 'bg-amber-50 text-amber-800 border-amber-200',
  accept: 'bg-[#E8F7F4] text-[#183A63] border-[#57B8A6]/50',
  reject: 'bg-rose-50 text-rose-700 border-rose-200',
  complete: 'bg-[#183A63] text-white border-[#183A63]',
  error: 'bg-rose-600 text-white border-rose-600',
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
      className="rounded-2xl border border-[#57B8A6]/50 bg-[#E8F7F4]/40 p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Wand2 className="w-4 h-4 text-[#183A63]" aria-hidden="true" />
            <h3 className="text-base font-bold text-[#0F172A]">Prompt Hardener Agent</h3>
            <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-white text-[#183A63] border border-[#57B8A6]/40 font-semibold">
              Goal: score &ge; {APP_CONFIG.hardenerTargetScore}, max {APP_CONFIG.hardenerMaxRounds}{' '}
              rounds
            </span>
          </div>
          <p className="text-xs text-slate-600 mt-0.5">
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
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
          >
            <Square className="w-3.5 h-3.5" aria-hidden="true" />
            Stop Agent
          </button>
        ) : (
          <button
            type="button"
            onClick={handleRunAgent}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#183A63] hover:bg-[#0F172A] text-white text-xs font-semibold shadow-xs cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 text-[#57B8A6]" aria-hidden="true" />
            {finalPrompt ? 'Re-run Hardener Agent' : 'Start Hardener Agent'}
          </button>
        )}
      </div>

      {errorMsg && (
        <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
          {errorMsg}
        </p>
      )}

      {/* Before / After Score Strip */}
      <div className="grid grid-cols-3 gap-3 text-center">
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
            Before
          </p>
          <p className="text-xl font-extrabold text-rose-600 tabular-nums">{initialScore}/100</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
            After
          </p>
          <p
            className={`text-xl font-extrabold tabular-nums ${
              scoreAfter >= 85
                ? 'text-[#3E9B8A]'
                : scoreAfter > initialScore
                  ? 'text-amber-600'
                  : 'text-slate-600'
            }`}
          >
            {scoreAfter}/100
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
            Rounds
          </p>
          <p className="text-xl font-extrabold text-[#183A63] tabular-nums">
            {roundsExecuted}/{APP_CONFIG.hardenerMaxRounds}
          </p>
        </div>
      </div>

      {/* Live Agent Step Timeline */}
      {steps.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2 max-h-64 overflow-y-auto">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#183A63]">
            Hardener Agent Loop ({mode === 'live' ? 'Realtime' : 'Demo'})
          </p>
          <ol className="space-y-1.5">
            {steps.map((step) => (
              <li key={`${step.seq}_${step.kind}`} className="flex items-start gap-2 text-xs">
                <span
                  className={`uppercase text-[10px] font-bold tracking-wider px-2 py-0.5 rounded-full border shrink-0 ${STEP_BADGE_STYLE[step.kind]}`}
                >
                  {step.kind}
                </span>
                <span className="font-mono text-[11px] text-slate-700">{step.message}</span>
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
                <span className="inline-flex items-center gap-1 text-[#3E9B8A] font-bold">
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  Prompt hardened (+{scoreAfter - initialScore} pts)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-amber-700 font-bold">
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
                className="inline-flex items-center gap-1.5 text-xs px-4 py-1.5 rounded-full bg-[#183A63] hover:bg-[#0F172A] text-white font-semibold cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#57B8A6]" aria-hidden="true" />
                    Copied hardened prompt
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[#57B8A6]" aria-hidden="true" />
                    Copy hardened prompt
                  </>
                )}
              </button>
              {onApplyToScanner && (
                <button
                  type="button"
                  onClick={() => onApplyToScanner(finalPrompt)}
                  className="inline-flex items-center gap-1.5 text-xs px-4 py-1.5 rounded-full bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-semibold cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Load into Scanner &amp; Re-test
                </button>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-3.5 font-mono text-xs space-y-0.5 max-h-64 overflow-y-auto">
            <p className="text-[11px] font-sans font-bold text-slate-500 uppercase tracking-wider mb-1.5">
              Before / After Diff
            </p>
            {diffLines.map((line, i) => (
              <div
                key={i}
                className={`px-2 py-0.5 rounded whitespace-pre-wrap break-words ${
                  line.kind === 'added'
                    ? 'bg-[#E8F7F4] text-[#183A63]'
                    : line.kind === 'removed'
                      ? 'bg-rose-50 text-rose-700 line-through'
                      : 'text-slate-500'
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
