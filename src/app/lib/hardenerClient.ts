import { APP_CONFIG } from '../../config';
import {
  simulateDemoHardenRound,
  type AgentStepEvent,
  type ExecutionMode,
  type HardenRoundRequest,
  type HardenRoundResponse,
} from '../../engine';
import type { LiveAttackResultRow } from './scannerClient';
import { ensureAnonymousSession, getSupabaseClient } from './supabaseClient';

export interface DiffLine {
  kind: 'unchanged' | 'added' | 'removed';
  text: string;
}

/**
 * Simple deterministic line-by-line diff for before/after system prompt comparison.
 */
export function computeLineDiff(beforeText: string, afterText: string): DiffLine[] {
  const beforeLines = beforeText.split(/\r?\n/);
  const afterLines = afterText.split(/\r?\n/);
  const beforeSet = new Set(beforeLines);
  const afterSet = new Set(afterLines);

  const result: DiffLine[] = [];
  for (const line of beforeLines) {
    if (!afterSet.has(line)) {
      result.push({ kind: 'removed', text: line });
    }
  }
  for (const line of afterLines) {
    if (beforeSet.has(line)) {
      result.push({ kind: 'unchanged', text: line });
    } else {
      result.push({ kind: 'added', text: line });
    }
  }
  return result;
}

async function callHardenRoundLive(
  req: HardenRoundRequest,
  signal: AbortSignal,
): Promise<HardenRoundResponse> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase client unavailable');
  await ensureAnonymousSession();

  const { data: sessionData } = await client.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) throw new Error('Anonymous session unavailable');

  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

  const res = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/functions/v1/harden-round`, {
    method: 'POST',
    signal,
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(req),
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Hardener round failed (${res.status})`);
  }

  return (await res.json()) as HardenRoundResponse;
}

export async function runHardenerAgentLoop(params: {
  mode: ExecutionMode;
  scanId: string;
  initialPrompt: string;
  initialScore: number;
  initialResults: LiveAttackResultRow[];
  signal: AbortSignal;
  onStep: (step: AgentStepEvent) => void;
  onRoundComplete: (res: HardenRoundResponse) => void;
}): Promise<{
  finalPrompt: string;
  scoreBefore: number;
  scoreAfter: number;
  roundsExecuted: number;
  llmCallsUsed: number;
}> {
  const { mode, scanId, initialPrompt, initialScore, initialResults, signal, onStep, onRoundComplete } =
    params;

  let currentPrompt = initialPrompt;
  let currentScore = initialScore;
  let failedIds = initialResults.filter((r) => r.verdict !== 'pass').map((r) => r.attackId);
  let passedIds = initialResults.filter((r) => r.verdict === 'pass').map((r) => r.attackId);
  const priorStrategies: string[] = [];
  let runId: string | undefined;
  let seqCounter = 0;
  let totalLlmCalls = 0;
  let roundsExecuted = 0;

  const client = mode === 'live' ? getSupabaseClient() : null;
  let stepsChannel: ReturnType<NonNullable<typeof client>['channel']> | null = null;
  const seenStepKeys = new Set<string>();

  for (let round = 1; round <= APP_CONFIG.hardenerMaxRounds; round++) {
    if (signal.aborted) break;
    if (currentScore >= APP_CONFIG.hardenerTargetScore && failedIds.length === 0) break;
    if (totalLlmCalls >= APP_CONFIG.hardenerMaxLlmCalls) break;

    roundsExecuted = round;
    const req: HardenRoundRequest = {
      scanId,
      runId,
      round,
      currentPrompt,
      failedAttackIds: failedIds,
      passedSampleAttackIds: passedIds.slice(0, 4),
      scoreBefore: currentScore,
      priorStrategies,
      llmCallsUsedSoFar: totalLlmCalls,
    };

    let res: HardenRoundResponse;
    if (mode === 'demo') {
      res = simulateDemoHardenRound(req);
      for (const s of res.steps) {
        if (signal.aborted) break;
        await new Promise((r) => setTimeout(r, 140));
        seqCounter += 1;
        onStep({
          runId: res.runId,
          seq: seqCounter,
          kind: s.kind,
          message: s.message,
          round,
          createdAt: new Date().toISOString(),
        });
      }
    } else {
      res = await callHardenRoundLive(req, signal);
      if (!runId && res.runId && client) {
        runId = res.runId;
        stepsChannel = client
          .channel(`agent_steps:${runId}`)
          .on(
            'postgres_changes',
            {
              event: 'INSERT',
              schema: 'public',
              table: 'agent_steps',
              filter: `run_id=eq.${runId}`,
            },
            (payload) => {
              const row = payload.new as {
                run_id: string;
                seq: number;
                kind: AgentStepEvent['kind'];
                message: string;
                created_at: string;
              };
              const key = `${row.seq}_${row.kind}`;
              if (!seenStepKeys.has(key)) {
                seenStepKeys.add(key);
                onStep({
                  runId: row.run_id,
                  seq: row.seq,
                  kind: row.kind,
                  message: row.message,
                  round,
                  createdAt: row.created_at,
                });
              }
            },
          )
          .subscribe();
      }
      for (const s of res.steps) {
        seqCounter += 1;
        const key = `${seqCounter}_${s.kind}`;
        if (!seenStepKeys.has(key)) {
          seenStepKeys.add(key);
          onStep({
            runId: res.runId,
            seq: seqCounter,
            kind: s.kind,
            message: s.message,
            round,
            createdAt: new Date().toISOString(),
          });
        }
      }
    }

    runId = res.runId;
    totalLlmCalls += res.llmCallsUsed;
    priorStrategies.push(res.strategy);
    onRoundComplete(res);

    if (res.accepted) {
      currentPrompt = res.rewrittenPrompt;
      currentScore = res.scoreAfter;
      passedIds = Array.from(new Set([...passedIds, ...res.fixedAttackIds]));
      failedIds = res.remainingFailedIds;
    }

    if (currentScore >= APP_CONFIG.hardenerTargetScore) {
      break;
    }
  }

  if (stepsChannel && client) {
    await client.removeChannel(stepsChannel);
  }

  seqCounter += 1;
  onStep({
    runId: runId ?? 'done',
    seq: seqCounter,
    kind: 'complete',
    message:
      currentScore >= APP_CONFIG.hardenerTargetScore
        ? `Target reached (${currentScore}/100 >= ${APP_CONFIG.hardenerTargetScore}) in ${roundsExecuted} round(s).`
        : `Stopped after ${roundsExecuted} round(s) at score ${currentScore}/100.`,
    round: roundsExecuted,
    createdAt: new Date().toISOString(),
  });

  return {
    finalPrompt: currentPrompt,
    scoreBefore: initialScore,
    scoreAfter: currentScore,
    roundsExecuted,
    llmCallsUsed: totalLlmCalls,
  };
}
