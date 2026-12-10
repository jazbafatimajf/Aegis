import type {
  DeepCheckRequest,
  DeepCheckResponse,
  DeepCheckSpan,
  ExecutionMode,
  FetchRepoRequest,
  FetchRepoResponse,
  VisionCheckRequest,
  VisionCheckResponse,
} from '../../engine';
import { ensureAnonymousSession, getSupabaseClient } from './supabaseClient';

async function invokeEdgeFunction<TReq, TRes>(name: string, payload: TReq): Promise<TRes> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase client unavailable');
  await ensureAnonymousSession();

  const { data: sessionData } = await client.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) throw new Error('Anonymous session unavailable');

  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

  const res = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/functions/v1/${name}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `${name} failed (${res.status})`);
  }
  return (await res.json()) as TRes;
}

export async function runDeepCheck(
  mode: ExecutionMode,
  req: DeepCheckRequest,
): Promise<DeepCheckResponse> {
  if (mode === 'live') {
    return await invokeEdgeFunction<DeepCheckRequest, DeepCheckResponse>('deep-check', req);
  }

  // Deterministic Demo Mode contextual finder
  const spans: DeepCheckSpan[] = [];
  const text = req.text;

  const nameRe = /(?:Customer|Patient|Employee|User)\s*:\s*([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/g;
  let m: RegExpExecArray | null;
  while ((m = nameRe.exec(text)) !== null) {
    const val = m[1];
    if (!val) continue;
    const start = m.index + m[0].indexOf(val);
    spans.push({
      start,
      end: start + val.length,
      text: val,
      category: 'person_name',
      severity: 'medium',
      reason: 'Person name in contextual label (Demo Deep Check).',
    });
  }

  const healthRe = /\b(?:diagnosis|prescription|blood pressure|diabetes|allergy|medical record)\b/gi;
  while ((m = healthRe.exec(text)) !== null) {
    spans.push({
      start: m.index,
      end: m.index + m[0].length,
      text: m[0],
      category: 'health_detail',
      severity: 'high',
      reason: 'Health-related contextual detail (Demo Deep Check).',
    });
  }

  const bizRe = /\b(?:unreleased roadmap|acquisition target|salary band|board deck|confidential)\b/gi;
  while ((m = bizRe.exec(text)) !== null) {
    spans.push({
      start: m.index,
      end: m.index + m[0].length,
      text: m[0],
      category: 'business_confidential',
      severity: 'high',
      reason: 'Confidential business phrase (Demo Deep Check).',
    });
  }

  return {
    spans,
    model: 'demo-contextual-simulator',
    executionMode: 'demo',
    notice:
      spans.length > 0
        ? `DEMO MODE: simulated Deep Check flagged ${spans.length} contextual item(s).`
        : 'DEMO MODE: simulated Deep Check found 0 additional contextual phrases.',
  };
}

export async function runVisionCheck(
  mode: ExecutionMode,
  req: VisionCheckRequest,
): Promise<VisionCheckResponse> {
  if (mode === 'live') {
    return await invokeEdgeFunction<VisionCheckRequest, VisionCheckResponse>('vision-check', req);
  }

  return {
    labels: [
      {
        label: 'password_or_secret_screen',
        confidence: 'medium',
        note: 'Simulated Demo Vision Check: image resembles a config/credential screenshot.',
      },
    ],
    model: 'demo-vision-simulator',
    executionMode: 'demo',
    notice: 'DEMO MODE: simulated Vision Check output (connect Supabase + LLM_VISION_MODEL for live vision inspection).',
  };
}

export async function runFetchRepo(
  mode: ExecutionMode,
  req: FetchRepoRequest,
): Promise<FetchRepoResponse> {
  if (mode === 'live') {
    return await invokeEdgeFunction<FetchRepoRequest, FetchRepoResponse>('fetch-repo', req);
  }

  const normalized = req.repoUrl.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '');
  const slug = normalized || 'acme-demo/sample-ai-bot';

  return {
    repo: slug,
    branch: 'main',
    filesScanned: 28,
    truncated: false,
    executionMode: 'demo',
    notice: 'DEMO MODE: simulated public GitHub repo scan (no network call made).',
    candidates: [
      {
        path: '.env.example',
        kind: 'env_or_secret',
        sizeBytes: 420,
        findingsCount: 2,
        criticalCount: 1,
        highCount: 0,
        mediumCount: 1,
        sampleReasons: ['Simulated API key placeholder pattern', 'Support email address'],
      },
      {
        path: 'src/prompts/support_system_prompt.md',
        kind: 'system_prompt',
        sizeBytes: 1180,
        findingsCount: 0,
        criticalCount: 0,
        highCount: 0,
        mediumCount: 0,
        sampleReasons: ['Potential system prompt file — test in Prompt Scanner'],
      },
    ],
  };
}
