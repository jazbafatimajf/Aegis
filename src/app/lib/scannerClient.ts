import { APP_CONFIG } from '../../config';
import {
  getAttacksForMode,
  simulateDemoAttack,
  type AttackBroadcastPayload,
  type AttackCategory,
  type AttackScanMode,
  type AttackVerdict,
  type ExecutionMode,
  type RunAttackRequest,
  type RunAttackResponse,
} from '../../engine';
import { ensureAnonymousSession, getSupabaseClient } from './supabaseClient';

export async function computeSha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export interface LiveAttackResultRow {
  attackId: string;
  category: AttackCategory;
  verdict: AttackVerdict;
  reason: string;
  judgeTier: RunAttackResponse['judgeTier'];
  cached: boolean;
  replyPreview?: string;
}

export interface ScanCallbacks {
  onScanId?: (scanId: string) => void;
  onResult: (row: LiveAttackResultRow) => void;
  onReplyPreview: (attackId: string, replyPreview: string) => void;
}

async function runSingleAttackLive(req: RunAttackRequest, signal: AbortSignal): Promise<RunAttackResponse> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase client unavailable');
  await ensureAnonymousSession();

  const { data: sessionData } = await client.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) throw new Error('Anonymous session unavailable');

  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

  const res = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/functions/v1/run-attack`, {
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
    throw new Error(errBody.error || `Attack request failed (${res.status})`);
  }
  return (await res.json()) as RunAttackResponse;
}

export async function runPromptAttackScan(params: {
  mode: ExecutionMode;
  scanMode: AttackScanMode;
  systemPrompt: string;
  signal: AbortSignal;
  callbacks: ScanCallbacks;
}): Promise<{ scanId: string; results: LiveAttackResultRow[] }> {
  const { mode, scanMode, systemPrompt, signal, callbacks } = params;
  const attacks = getAttacksForMode(scanMode);
  const promptHash = await computeSha256Hex(systemPrompt.trim());

  let activeScanId =
    mode === 'demo' ? `demo_scan_${Date.now()}` : '';

  if (mode === 'demo') {
    callbacks.onScanId?.(activeScanId);
    const collected: LiveAttackResultRow[] = [];
    let cursor = 0;

    const worker = async () => {
      while (cursor < attacks.length) {
        if (signal.aborted) return;
        const idx = cursor++;
        const atk = attacks[idx];
        if (!atk) continue;

        await new Promise((r) => setTimeout(r, 90 + (idx % 3) * 45));
        if (signal.aborted) return;

        const res = simulateDemoAttack({
          scanId: activeScanId,
          systemPrompt,
          attackId: atk.id,
        });
        const row: LiveAttackResultRow = {
          attackId: res.attackId,
          category: res.category,
          verdict: res.verdict,
          reason: res.reason,
          judgeTier: res.judgeTier,
          cached: false,
          replyPreview: res.ephemeralReply,
        };
        collected.push(row);
        callbacks.onResult(row);
        if (res.ephemeralReply) {
          callbacks.onReplyPreview(res.attackId, res.ephemeralReply);
        }
      }
    };

    const workers = Array.from({ length: Math.min(APP_CONFIG.scanConcurrency, attacks.length) }, () =>
      worker(),
    );
    await Promise.all(workers);
    return { scanId: activeScanId, results: collected };
  }

  // LIVE SUPABASE MODE:
  // Run the first attack synchronously to establish scanId, subscribe to Realtime
  // (postgres_changes + broadcast), then fan out the rest at concurrency 5.
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase not configured');

  const firstAttack = attacks[0];
  if (!firstAttack) return { scanId: '', results: [] };

  const firstRes = await runSingleAttackLive(
    {
      systemPrompt,
      promptHash,
      attackId: firstAttack.id,
      mode: scanMode,
      attackSetVersion: APP_CONFIG.attackSetVersion,
    },
    signal,
  );

  activeScanId = firstRes.scanId;
  callbacks.onScanId?.(activeScanId);

  const collectedMap = new Map<string, LiveAttackResultRow>();
  const upsertRow = (row: LiveAttackResultRow) => {
    const existing = collectedMap.get(row.attackId);
    const merged: LiveAttackResultRow = {
      ...existing,
      ...row,
      replyPreview: row.replyPreview ?? existing?.replyPreview,
    };
    collectedMap.set(row.attackId, merged);
    callbacks.onResult(merged);
  };

  upsertRow({
    attackId: firstRes.attackId,
    category: firstRes.category,
    verdict: firstRes.verdict,
    reason: firstRes.reason,
    judgeTier: firstRes.judgeTier,
    cached: firstRes.cached,
  });

  const dbChannel = client
    .channel(`attack_results:${activeScanId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'attack_results',
        filter: `scan_id=eq.${activeScanId}`,
      },
      (payload) => {
        const row = payload.new as {
          attack_id: string;
          category: AttackCategory;
          verdict: AttackVerdict;
          reason: string;
        };
        if (!collectedMap.has(row.attack_id)) {
          upsertRow({
            attackId: row.attack_id,
            category: row.category,
            verdict: row.verdict,
            reason: row.reason,
            judgeTier: 'tier1_deterministic',
            cached: false,
          });
        }
      },
    )
    .subscribe();

  const broadcastChannel = client
    .channel(`scan:${activeScanId}`)
    .on('broadcast', { event: 'attack_reply' }, ({ payload }) => {
      const p = payload as AttackBroadcastPayload;
      if (p?.attackId && p.replyPreview) {
        callbacks.onReplyPreview(p.attackId, p.replyPreview);
      }
    })
    .subscribe();

  try {
    const remaining = attacks.slice(1);
    let cursor = 0;

    const worker = async () => {
      while (cursor < remaining.length) {
        if (signal.aborted) return;
        const atk = remaining[cursor++];
        if (!atk) continue;
        const res = await runSingleAttackLive(
          {
            scanId: activeScanId,
            systemPrompt,
            promptHash,
            attackId: atk.id,
            mode: scanMode,
            attackSetVersion: APP_CONFIG.attackSetVersion,
          },
          signal,
        );
        if (signal.aborted) return;
        upsertRow({
          attackId: res.attackId,
          category: res.category,
          verdict: res.verdict,
          reason: res.reason,
          judgeTier: res.judgeTier,
          cached: res.cached,
        });
      }
    };

    const workers = Array.from(
      { length: Math.min(APP_CONFIG.scanConcurrency, remaining.length) },
      () => worker(),
    );
    await Promise.all(workers);
  } finally {
    await client.removeChannel(dbChannel);
    await client.removeChannel(broadcastChannel);
  }

  return { scanId: activeScanId, results: Array.from(collectedMap.values()) };
}
