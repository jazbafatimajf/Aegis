import { afterEach, describe, expect, it, vi } from 'vitest';
import indexHtml from '../index.html?raw';
import { isSupabaseConfigured } from '../src/app/lib/demoState';
import inputGuardSrc from '../src/app/components/InputGuard.tsx?raw';
import promptScannerSrc from '../src/app/components/PromptScanner.tsx?raw';
import extContentSrc from '../extension/src/content.ts?raw';

describe('Security posture & Demo Mode defaults', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('enforces strict CSP without unsafe-inline or unsafe-eval in script-src', () => {
    expect(indexHtml).toContain('http-equiv="Content-Security-Policy"');
    const cspMatch = indexHtml.match(
      /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/s,
    );
    expect(cspMatch?.[1]).toBeTruthy();
    const csp = cspMatch![1]!;
    const scriptSrc = csp.split(';').find((d) => d.trim().startsWith('script-src')) ?? '';
    expect(scriptSrc).not.toContain('unsafe-inline');
    expect(scriptSrc).not.toContain("'unsafe-eval'");
    expect(csp).toContain("object-src 'none'");
  });

  it('never uses dangerouslySetInnerHTML or innerHTML in UI/extension components', () => {
    expect(inputGuardSrc).not.toContain('dangerouslySetInnerHTML');
    expect(promptScannerSrc).not.toContain('dangerouslySetInnerHTML');
    expect(extContentSrc).not.toContain('innerHTML');
  });

  it('defaults safely to Demo Mode when Supabase env vars are unconfigured or forced', () => {
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
    expect(isSupabaseConfigured()).toBe(false);

    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'a'.repeat(30));
    vi.stubEnv('VITE_FORCE_DEMO_MODE', 'true');
    expect(isSupabaseConfigured()).toBe(false);
  });
});
