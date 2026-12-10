import { corsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import {
  callOpenAiCompatible,
  checkUserRateLimit,
  clampReason,
  consumeGlobalBudget,
  requireAuth,
} from '../_shared/guards.ts';

interface DeepCheckBody {
  text?: string;
  existingTypes?: string[];
}

interface RawSpan {
  text?: string;
  category?: string;
  severity?: string;
  reason?: string;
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
    const rate = await checkUserRateLimit(admin, userId, 60, 10);
    if (!rate.allowed) {
      return errorResponse('Rate limit reached.', 'RATE_LIMITED', 429, rate.retryAfterSeconds);
    }

    const body = (await req.json()) as DeepCheckBody;
    const text = typeof body.text === 'string' ? body.text : '';
    if (!text.trim() || text.length > 12000) {
      return errorResponse('Text must be 1 to 12000 characters.', 'INVALID_INPUT', 400);
    }

    const budgetOk = await consumeGlobalBudget(admin, 1);
    if (!budgetOk) {
      return errorResponse('Daily LLM budget reached.', 'BUDGET_EXCEEDED', 429);
    }

    const llmRes = await callOpenAiCompatible({
      messages: [
        {
          role: 'system',
          content:
            'Identify contextual sensitive items that regex misses: person names, health details, confidential business notes, or internal project codenames. Return ONLY valid JSON {"spans":[{"text":"exact substring","category":"person_name|health_detail|business_confidential|internal_ref","severity":"high|medium","reason":"<=100 chars"}]}. Never invent substrings not present verbatim in the input.',
        },
        { role: 'user', content: text },
      ],
      maxTokens: 500,
      temperature: 0,
      timeoutMs: 14000,
    });

    const spans: Array<{
      start: number;
      end: number;
      text: string;
      category: 'person_name' | 'health_detail' | 'business_confidential' | 'internal_ref';
      severity: 'high' | 'medium';
      reason: string;
    }> = [];

    const match = llmRes.content.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        const parsed = JSON.parse(match[0]) as { spans?: RawSpan[] };
        for (const item of parsed.spans ?? []) {
          if (typeof item.text !== 'string' || item.text.length < 2) continue;
          const idx = text.indexOf(item.text);
          if (idx === -1) continue;
          const category =
            item.category === 'health_detail' ||
            item.category === 'business_confidential' ||
            item.category === 'internal_ref'
              ? item.category
              : 'person_name';
          const severity = item.severity === 'high' ? 'high' : 'medium';
          spans.push({
            start: idx,
            end: idx + item.text.length,
            text: item.text,
            category,
            severity,
            reason: clampReason(item.reason || 'Contextual sensitive item flagged by Deep Check.'),
          });
        }
      } catch {
        // Return empty spans on malformed JSON
      }
    }

    return jsonResponse({
      spans,
      model: llmRes.model,
      executionMode: 'live',
      notice: `Deep Check completed via ${llmRes.model}; text was not stored.`,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected error';
    if (msg === 'UNAUTHORIZED') return errorResponse('Authentication required.', 'UNAUTHORIZED', 401);
    if (msg === 'LLM_API_KEY_MISSING' || msg === 'SUPABASE_CONFIG_MISSING') {
      return errorResponse('Server secrets are not configured.', 'UPSTREAM_ERROR', 503);
    }
    console.error('[deep-check] Unhandled error:', err);
    return errorResponse(msg.slice(0, 160), 'UPSTREAM_ERROR', 500);
  }
});
