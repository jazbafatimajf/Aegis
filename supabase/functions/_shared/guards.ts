import { createClient, type SupabaseClient, type User } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

export interface AuthContext {
  user: User;
  userId: string;
  admin: SupabaseClient;
}

export interface DbErrorLike {
  message?: string;
  details?: string | null;
  hint?: string | null;
  code?: string;
}

export function logDbError(scope: string, operation: string, error: DbErrorLike | null | undefined): void {
  if (!error) return;
  console.error(`[${scope}] DB error during ${operation}:`, {
    message: error.message,
    details: error.details ?? null,
    hint: error.hint ?? null,
    code: error.code ?? null,
  });
}

export function isUuid(value: string | undefined | null): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export async function requireAuth(req: Request): Promise<AuthContext> {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');

  if (!supabaseUrl || !serviceKey || !anonKey) {
    throw new Error('SUPABASE_CONFIG_MISSING');
  }

  const authHeader = req.headers.get('Authorization');
  const bearerMatch = authHeader?.match(/^Bearer\s+(.+)$/i);
  const jwt = bearerMatch?.[1]?.trim();
  if (!jwt) {
    throw new Error('UNAUTHORIZED');
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  });

  const { data, error } = await userClient.auth.getUser(jwt);
  if (error || !data?.user?.id) {
    console.error('[auth] userClient.auth.getUser failed:', {
      message: error?.message ?? 'Missing user in auth response',
      status: error?.status ?? null,
    });
    throw new Error('UNAUTHORIZED');
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  return { user: data.user, userId: data.user.id, admin };
}

/**
 * Per-user sliding window rate limiter backed by public.rate_limits.
 * Example: max 120 attack/round requests per 10 minutes (~5 full scans).
 */
export async function checkUserRateLimit(
  admin: SupabaseClient,
  userId: string,
  maxCalls = 120,
  windowMinutes = 10,
): Promise<{ allowed: boolean; retryAfterSeconds?: number }> {
  const now = new Date();
  const windowMs = windowMinutes * 60 * 1000;

  const { data: row, error: selectErr } = await admin
    .from('rate_limits')
    .select('window_start, count')
    .eq('user_id', userId)
    .maybeSingle();

  if (selectErr) {
    logDbError('rate_limits', 'select', selectErr);
  }

  if (!row) {
    const { error: upsertErr } = await admin.from('rate_limits').upsert(
      {
        user_id: userId,
        window_start: now.toISOString(),
        count: 1,
      },
      { onConflict: 'user_id' },
    );
    if (upsertErr) {
      logDbError('rate_limits', 'upsert initial row', upsertErr);
    }
    return { allowed: true };
  }

  const startMs = new Date(row.window_start as string).getTime();
  if (now.getTime() - startMs > windowMs) {
    const { error: resetErr } = await admin
      .from('rate_limits')
      .update({ window_start: now.toISOString(), count: 1 })
      .eq('user_id', userId);
    if (resetErr) {
      logDbError('rate_limits', 'reset window', resetErr);
    }
    return { allowed: true };
  }

  const currentCount = Number(row.count) || 0;
  if (currentCount >= maxCalls) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((startMs + windowMs - now.getTime()) / 1000),
    );
    return { allowed: false, retryAfterSeconds };
  }

  const { error: incErr } = await admin
    .from('rate_limits')
    .update({ count: currentCount + 1 })
    .eq('user_id', userId);
  if (incErr) {
    logDbError('rate_limits', 'increment count', incErr);
  }

  return { allowed: true };
}

/**
 * Enforces global daily LLM call budget via public.global_daily_budget.
 */
export async function consumeGlobalBudget(
  admin: SupabaseClient,
  callsToAdd = 1,
): Promise<boolean> {
  const maxDaily = Number(Deno.env.get('GLOBAL_DAILY_LLM_BUDGET') ?? '1500');
  const today = new Date().toISOString().slice(0, 10);

  const { data: row, error: selectErr } = await admin
    .from('global_daily_budget')
    .select('calls')
    .eq('day', today)
    .maybeSingle();

  if (selectErr) {
    logDbError('global_daily_budget', 'select', selectErr);
  }

  const current = Number(row?.calls ?? 0);
  if (current + callsToAdd > maxDaily) {
    return false;
  }

  if (!row) {
    const { error: upsertErr } = await admin
      .from('global_daily_budget')
      .upsert({ day: today, calls: callsToAdd }, { onConflict: 'day' });
    if (upsertErr) {
      logDbError('global_daily_budget', 'upsert initial day', upsertErr);
    }
  } else {
    const { error: updateErr } = await admin
      .from('global_daily_budget')
      .update({ calls: current + callsToAdd })
      .eq('day', today);
    if (updateErr) {
      logDbError('global_daily_budget', 'update calls', updateErr);
    }
  }
  return true;
}

export async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function getLlmConfig() {
  const baseUrl = (Deno.env.get('LLM_BASE_URL') ?? 'https://api.openai.com/v1').replace(/\/+$/, '');
  const apiKey = Deno.env.get('LLM_API_KEY') ?? '';
  const model = Deno.env.get('LLM_MODEL') ?? 'gpt-4o-mini';
  const visionModel = Deno.env.get('LLM_VISION_MODEL') ?? model;
  return { baseUrl, apiKey, model, visionModel };
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content:
    | string
    | Array<
        | { type: 'text'; text: string }
        | { type: 'image_url'; image_url: { url: string } }
      >;
}

export async function callOpenAiCompatible(params: {
  messages: ChatMessage[];
  model?: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}): Promise<{ content: string; model: string }> {
  const cfg = getLlmConfig();
  if (!cfg.apiKey) {
    throw new Error('LLM_API_KEY_MISSING');
  }

  const chosenModel = params.model ?? cfg.model;
  const response = await fetch(`${cfg.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(params.timeoutMs ?? 15000),
    body: JSON.stringify({
      model: chosenModel,
      messages: params.messages,
      max_tokens: params.maxTokens ?? 450,
      temperature: params.temperature ?? 0.2,
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`LLM upstream error (${response.status}): ${errText.slice(0, 120)}`);
  }

  const json = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    model?: string;
  };
  const content = json.choices?.[0]?.message?.content ?? '';
  return { content, model: json.model ?? chosenModel };
}

export function clampReason(reason: string): string {
  const cleaned = reason.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= 140) return cleaned;
  return `${cleaned.slice(0, 137)}...`;
}
