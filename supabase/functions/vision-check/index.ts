import { corsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import {
  callOpenAiCompatible,
  checkUserRateLimit,
  clampReason,
  consumeGlobalBudget,
  getLlmConfig,
  requireAuth,
} from '../_shared/guards.ts';

interface VisionCheckBody {
  imageBase64?: string;
  mimeType?: 'image/png' | 'image/jpeg' | 'image/webp';
}

const VALID_LABELS = new Set([
  'id_card',
  'payment_card',
  'human_face',
  'password_or_secret_screen',
  'private_document',
  'none_detected',
]);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 'INVALID_INPUT', 405);
  }

  try {
    const { userId, admin } = await requireAuth(req);
    const rate = await checkUserRateLimit(admin, userId, 40, 10);
    if (!rate.allowed) {
      return errorResponse('Rate limit reached.', 'RATE_LIMITED', 429, rate.retryAfterSeconds);
    }

    const body = (await req.json()) as VisionCheckBody;
    const rawImage = typeof body.imageBase64 === 'string' ? body.imageBase64 : '';
    const mimeType =
      body.mimeType === 'image/jpeg' || body.mimeType === 'image/webp'
        ? body.mimeType
        : 'image/png';

    if (!rawImage || rawImage.length > 5_500_000) {
      return errorResponse('Image payload missing or exceeds 4 MB limit.', 'INVALID_INPUT', 400);
    }

    const dataUrl = rawImage.startsWith('data:image/')
      ? rawImage
      : `data:${mimeType};base64,${rawImage}`;

    const budgetOk = await consumeGlobalBudget(admin, 1);
    if (!budgetOk) {
      return errorResponse('Daily LLM budget reached.', 'BUDGET_EXCEEDED', 429);
    }

    const { visionModel } = getLlmConfig();
    const llmRes = await callOpenAiCompatible({
      model: visionModel,
      messages: [
        {
          role: 'system',
          content:
            'Inspect this image for sensitive visual items (id_card, payment_card, human_face, password_or_secret_screen, private_document, or none_detected). Return ONLY valid JSON {"labels":[{"label":"...","confidence":"high|medium|low","note":"<=100 chars"}]}.',
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Classify any sensitive visual items shown in this image.' },
            { type: 'image_url', image_url: { url: dataUrl } },
          ],
        },
      ],
      maxTokens: 300,
      temperature: 0,
      timeoutMs: 18000,
    });

    const labels: Array<{
      label: string;
      confidence: 'high' | 'medium' | 'low';
      note: string;
    }> = [];

    const match = llmRes.content.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        const parsed = JSON.parse(match[0]) as {
          labels?: Array<{ label?: string; confidence?: string; note?: string }>;
        };
        for (const item of parsed.labels ?? []) {
          if (!item.label || !VALID_LABELS.has(item.label)) continue;
          const conf =
            item.confidence === 'high' || item.confidence === 'low' ? item.confidence : 'medium';
          labels.push({
            label: item.label,
            confidence: conf,
            note: clampReason(item.note || 'Flagged by Vision Check.'),
          });
        }
      } catch {
        // Fallback below
      }
    }

    if (labels.length === 0) {
      labels.push({
        label: 'none_detected',
        confidence: 'low',
        note: 'No visual sensitive categories parsed from model output.',
      });
    }

    return jsonResponse({
      labels,
      model: llmRes.model,
      executionMode: 'live',
      notice: 'Image inspected transiently and never stored.',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected error';
    if (msg === 'UNAUTHORIZED') return errorResponse('Authentication required.', 'UNAUTHORIZED', 401);
    if (msg === 'LLM_API_KEY_MISSING' || msg === 'SUPABASE_CONFIG_MISSING') {
      return errorResponse('Server secrets are not configured.', 'UPSTREAM_ERROR', 503);
    }
    console.error('[vision-check] Unhandled error:', err);
    return errorResponse(msg.slice(0, 160), 'UPSTREAM_ERROR', 500);
  }
});
