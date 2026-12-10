import type { ExecutionMode, LeakCategory, LeakCountsMap } from '../../engine';
import { getSupabaseClient, ensureAnonymousSession } from './supabaseClient';

export const INITIAL_DEMO_COUNTS: LeakCountsMap = {
  secrets_caught: 142,
  pii_caught: 289,
  prompts_tested: 64,
  prompts_hardened: 27,
  files_redacted: 38,
};

export const EMPTY_COUNTS: LeakCountsMap = {
  secrets_caught: 0,
  pii_caught: 0,
  prompts_tested: 0,
  prompts_hardened: 0,
  files_redacted: 0,
};

export async function fetchInitialLeakCounts(mode: ExecutionMode): Promise<LeakCountsMap> {
  if (mode === 'demo') {
    return { ...INITIAL_DEMO_COUNTS };
  }
  const client = getSupabaseClient();
  if (!client) return { ...INITIAL_DEMO_COUNTS };

  const { data, error } = await client.from('leak_counts').select('category, total');
  if (error || !data) {
    return { ...EMPTY_COUNTS };
  }
  const map: LeakCountsMap = { ...EMPTY_COUNTS };
  for (const row of data as Array<{ category: string; total: number | string }>) {
    if (row.category in map) {
      map[row.category as LeakCategory] = Number(row.total) || 0;
    }
  }
  return map;
}

export async function incrementLeakCounter(
  mode: ExecutionMode,
  category: LeakCategory,
  amount: number,
  onLocalUpdate: (category: LeakCategory, delta: number) => void,
): Promise<void> {
  const safeAmount = Math.max(1, Math.min(50, Math.floor(amount)));
  onLocalUpdate(category, safeAmount);

  if (mode === 'demo') return;

  const client = getSupabaseClient();
  if (!client) return;

  await ensureAnonymousSession();
  await client.rpc('increment_leak', {
    p_category: category,
    p_n: safeAmount,
  });
}

export function subscribeToLeakCounts(
  mode: ExecutionMode,
  onRowUpdate: (category: LeakCategory, total: number) => void,
): () => void {
  if (mode === 'demo') return () => {};
  const client = getSupabaseClient();
  if (!client) return () => {};

  const channel = client
    .channel('public:leak_counts')
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'leak_counts' },
      (payload) => {
        const row = payload.new as { category?: string; total?: number | string };
        if (row.category && typeof row.total !== 'undefined') {
          onRowUpdate(row.category as LeakCategory, Number(row.total) || 0);
        }
      },
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}
