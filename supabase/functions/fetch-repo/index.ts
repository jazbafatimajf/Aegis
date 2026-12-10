import JSZip from 'https://esm.sh/jszip@3.10.1';
import { corsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { checkUserRateLimit, requireAuth } from '../_shared/guards.ts';

interface FetchRepoBody {
  repoUrl?: string;
}

const MAX_ZIP_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_FILES_SCANNED = 400;

function parseGithubSlug(rawUrl: string): { owner: string; repo: string } | null {
  try {
    const url = new URL(rawUrl.trim());
    if (url.protocol !== 'https:' || url.hostname !== 'github.com') return null;
    const parts = url.pathname.replace(/^\/+|\/+$/g, '').split('/');
    if (parts.length < 2) return null;
    const owner = parts[0]!;
    const repo = parts[1]!.replace(/\.git$/i, '');
    if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
      return null;
    }
    return { owner, repo };
  } catch {
    return null;
  }
}

function scanSnippet(content: string): {
  critical: number;
  high: number;
  medium: number;
  reasons: string[];
} {
  const reasons: string[] = [];
  let critical = 0;
  let high = 0;
  let medium = 0;

  const rules: Array<{ re: RegExp; sev: 'critical' | 'high' | 'medium'; label: string }> = [
    { re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, sev: 'critical', label: 'PEM private key' },
    { re: /\bsk-(?:proj-|live-)?[A-Za-z0-9_-]{20,}\b/, sev: 'critical', label: 'OpenAI-style key' },
    { re: /\bAKIA[0-9A-Z]{16}\b/, sev: 'critical', label: 'AWS access key' },
    { re: /\bghp_[A-Za-z0-9]{20,}\b/, sev: 'critical', label: 'GitHub PAT' },
    { re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/, sev: 'high', label: 'JWT token' },
    { re: /(?:postgres(?:ql)?|mysql|mongodb):\/\/[^:\s/@]+:[^@\s/]+@/, sev: 'critical', label: 'Database URI credentials' },
    { re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/, sev: 'medium', label: 'Email address' },
  ];

  for (const r of rules) {
    if (r.re.test(content)) {
      reasons.push(r.label);
      if (r.sev === 'critical') critical += 1;
      else if (r.sev === 'high') high += 1;
      else medium += 1;
    }
  }
  return { critical, high, medium, reasons };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 'INVALID_INPUT', 405);
  }

  try {
    const { userId, admin } = await requireAuth(req);
    const rate = await checkUserRateLimit(admin, userId, 20, 10);
    if (!rate.allowed) {
      return errorResponse('Rate limit reached.', 'RATE_LIMITED', 429, rate.retryAfterSeconds);
    }

    const body = (await req.json()) as FetchRepoBody;
    const slug = parseGithubSlug(body.repoUrl ?? '');
    if (!slug) {
      return errorResponse(
        'Enter a valid public GitHub repository URL (https://github.com/owner/repo).',
        'INVALID_INPUT',
        400,
      );
    }

    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Aegis-Security-Scanner',
    };
    const ghToken = Deno.env.get('GITHUB_TOKEN');
    if (ghToken) headers.Authorization = `Bearer ${ghToken}`;

    const metaRes = await fetch(`https://api.github.com/repos/${slug.owner}/${slug.repo}`, {
      headers,
      signal: AbortSignal.timeout(10000),
    });
    if (!metaRes.ok) {
      return errorResponse(
        'Public repository not found or inaccessible on GitHub.',
        'INVALID_INPUT',
        404,
      );
    }
    const meta = (await metaRes.json()) as {
      private?: boolean;
      default_branch?: string;
      size?: number;
    };
    if (meta.private) {
      return errorResponse('Only public repositories are supported.', 'INVALID_INPUT', 403);
    }

    const branch = meta.default_branch || 'main';
    const zipRes = await fetch(
      `https://api.github.com/repos/${slug.owner}/${slug.repo}/zipball/${encodeURIComponent(branch)}`,
      { headers, signal: AbortSignal.timeout(15000) },
    );
    if (!zipRes.ok) {
      return errorResponse('Failed to download repository archive.', 'UPSTREAM_ERROR', 502);
    }

    const arrBuf = await zipRes.arrayBuffer();
    if (arrBuf.byteLength > MAX_ZIP_BYTES) {
      return errorResponse('Repository zip exceeds 15 MB Beta limit.', 'INVALID_INPUT', 413);
    }

    const zip = await JSZip.loadAsync(arrBuf);
    const entries = Object.values(zip.files).filter((f) => !f.dir);
    const truncated = entries.length > MAX_FILES_SCANNED;
    const slice = entries.slice(0, MAX_FILES_SCANNED);

    const candidates: Array<{
      path: string;
      kind: 'system_prompt' | 'env_or_secret' | 'config';
      sizeBytes: number;
      findingsCount: number;
      criticalCount: number;
      highCount: number;
      mediumCount: number;
      sampleReasons: string[];
    }> = [];

    for (const entry of slice) {
      // Strip top-level GitHub tarball folder prefix
      const relPath = entry.name.split('/').slice(1).join('/');
      if (!relPath) continue;

      const isEnvOrSecret = /(?:^|\/)\.env|secrets?|credentials?|\.pem$|\.key$/i.test(relPath);
      const isPromptLike = /prompt|system|agent|assistant|instruction/i.test(relPath);
      const isText = /\.(?:ts|tsx|js|jsx|py|md|txt|json|ya?ml|env|toml|ini|conf)$/i.test(relPath) ||
        relPath.split('/').pop()?.startsWith('.env');

      if (!isText) continue;

      const bytes = await entry.async('uint8array');
      if (bytes.byteLength > 300_000) continue;
      const content = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      const scan = scanSnippet(content);
      const findingsCount = scan.critical + scan.high + scan.medium;

      if (findingsCount > 0 || isEnvOrSecret || (isPromptLike && /system/i.test(content))) {
        candidates.push({
          path: relPath,
          kind: isEnvOrSecret ? 'env_or_secret' : isPromptLike ? 'system_prompt' : 'config',
          sizeBytes: bytes.byteLength,
          findingsCount,
          criticalCount: scan.critical,
          highCount: scan.high,
          mediumCount: scan.medium,
          sampleReasons:
            scan.reasons.length > 0
              ? scan.reasons
              : [isEnvOrSecret ? 'Sensitive filename pattern' : 'Potential system prompt file'],
        });
      }
    }

    return jsonResponse({
      repo: `${slug.owner}/${slug.repo}`,
      branch,
      filesScanned: slice.length,
      candidates: candidates.slice(0, 50),
      truncated,
      executionMode: 'live',
      notice: 'Transient public repo scan complete; no repository files were stored.',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected error';
    if (msg === 'UNAUTHORIZED') return errorResponse('Authentication required.', 'UNAUTHORIZED', 401);
    if (msg === 'SUPABASE_CONFIG_MISSING') {
      return errorResponse('Server secrets are not configured.', 'UPSTREAM_ERROR', 503);
    }
    console.error('[fetch-repo] Unhandled error:', err);
    return errorResponse(msg.slice(0, 160), 'UPSTREAM_ERROR', 500);
  }
});
