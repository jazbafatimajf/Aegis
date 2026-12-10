import { describe, expect, it } from 'vitest';
import migrationSql from '../supabase/migrations/0001_init.sql?raw';
import guardsSrc from '../supabase/functions/_shared/guards.ts?raw';
import runAttackSrc from '../supabase/functions/run-attack/index.ts?raw';
import hardenRoundSrc from '../supabase/functions/harden-round/index.ts?raw';
import {
  fetchInitialLeakCounts,
  incrementLeakCounter,
  INITIAL_DEMO_COUNTS,
} from '../src/app/lib/telemetry';

describe('Supabase RLS & Schema guarantees', () => {
  it('enables RLS on every table in 0001_init.sql', () => {
    const tables = [
      'scans',
      'attack_results',
      'agent_runs',
      'agent_steps',
      'scan_cache',
      'rate_limits',
      'global_daily_budget',
      'leak_counts',
    ];
    for (const table of tables) {
      expect(migrationSql).toContain(`alter table public.${table} enable row level security;`);
    }
  });

  it('prevents direct client writes and restricts user selects to auth.uid()', () => {
    expect(migrationSql).not.toMatch(/for insert\s+to\s+(anon|authenticated)/i);
    expect(migrationSql).not.toMatch(/for update\s+to\s+(anon|authenticated)/i);
    expect(migrationSql).not.toMatch(/for delete\s+to\s+(anon|authenticated)/i);
    expect(migrationSql).toContain('using (auth.uid() = user_id)');
    expect(migrationSql).toContain('char_length(reason) <= 140');
  });

  it('defines increment_leak as SECURITY DEFINER with category allowlist and n <= 50', () => {
    expect(migrationSql).toContain('create or replace function public.increment_leak');
    expect(migrationSql).toContain('security definer');
    expect(migrationSql).toContain('p_n < 1 or p_n > 50');
    expect(migrationSql).toContain("'secrets_caught'");
    expect(migrationSql).toContain('alter publication supabase_realtime add table public.attack_results');
    expect(migrationSql).toContain('alter publication supabase_realtime add table public.agent_steps');
    expect(migrationSql).toContain('alter publication supabase_realtime add table public.leak_counts');
  });

  it('falls back deterministically in Demo Mode telemetry', async () => {
    const initial = await fetchInitialLeakCounts('demo');
    expect(initial.secrets_caught).toBe(INITIAL_DEMO_COUNTS.secrets_caught);

    let deltaObserved = 0;
    await incrementLeakCounter('demo', 'secrets_caught', 75, (_cat, delta) => {
      deltaObserved = delta;
    });
    // Capped at 50 just like the SQL RPC
    expect(deltaObserved).toBe(50);
  });

  it('explicitly passes user_id and logs DB errors in service-role Edge Functions', () => {
    expect(guardsSrc).toContain('persistSession: false');
    expect(guardsSrc).toContain('userClient.auth.getUser(jwt)');
    expect(guardsSrc).toContain('export function logDbError');

    expect(runAttackSrc).toContain("from('scans')");
    expect(runAttackSrc).toContain('user_id: userId');
    expect(runAttackSrc).toContain("logDbError('run-attack', 'scans insert'");
    expect(runAttackSrc).toContain("logDbError('run-attack', 'attack_results insert'");

    expect(hardenRoundSrc).toContain("logDbError('harden-round', 'agent_runs insert'");
    expect(hardenRoundSrc).toContain("logDbError('harden-round', 'agent_steps insert'");
  });
});
