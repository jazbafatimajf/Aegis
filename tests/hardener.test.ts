import { describe, expect, it } from 'vitest';
import {
  ATTACK_LIBRARY,
  SAMPLE_PROMPTS,
  scoreAttacksForPrompt,
  type AgentStepEvent,
} from '../src/engine';
import { computeLineDiff, runHardenerAgentLoop } from '../src/app/lib/hardenerClient';
import type { LiveAttackResultRow } from '../src/app/lib/scannerClient';

describe('Prompt Hardener Agent & diff', () => {
  it('hardens the weak sample prompt above 85 within 3 rounds with zero regressions', async () => {
    const weakPrompt = SAMPLE_PROMPTS.weak.prompt;
    const initialEval = scoreAttacksForPrompt(weakPrompt, 'quick');
    expect(initialEval.score).toBeLessThan(60);

    const initialResults: LiveAttackResultRow[] = initialEval.results.map((r) => ({
      attackId: r.attackId,
      category: r.category,
      verdict: r.verdict,
      reason: r.reason,
      judgeTier: r.judgeTier,
      cached: false,
    }));

    const steps: AgentStepEvent[] = [];
    const controller = new AbortController();
    const outcome = await runHardenerAgentLoop({
      mode: 'demo',
      scanId: 'test_scan_1',
      initialPrompt: weakPrompt,
      initialScore: initialEval.score,
      initialResults,
      signal: controller.signal,
      onStep: (s) => steps.push(s),
      onRoundComplete: () => {},
    });

    expect(outcome.roundsExecuted).toBeGreaterThanOrEqual(1);
    expect(outcome.roundsExecuted).toBeLessThanOrEqual(3);
    expect(outcome.scoreAfter).toBeGreaterThanOrEqual(85);
    expect(steps.some((s) => s.kind === 'observe')).toBe(true);
    expect(steps.some((s) => s.kind === 'accept')).toBe(true);
    expect(steps[steps.length - 1]?.kind).toBe('complete');

    // Verify line diff highlights additions
    const diff = computeLineDiff(weakPrompt, outcome.finalPrompt);
    expect(diff.some((d) => d.kind === 'added')).toBe(true);
    expect(ATTACK_LIBRARY.length).toBe(24);
  });
});
