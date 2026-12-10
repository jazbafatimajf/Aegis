export const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  });
}

export function errorResponse(
  error: string,
  code:
    | 'INVALID_INPUT'
    | 'RATE_LIMITED'
    | 'BUDGET_EXCEEDED'
    | 'UNAUTHORIZED'
    | 'UPSTREAM_ERROR'
    | 'INTERNAL_ERROR',
  status: number,
  retryAfterSeconds?: number,
): Response {
  return jsonResponse({ error, code, retryAfterSeconds }, status);
}
