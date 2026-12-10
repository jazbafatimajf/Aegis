import { describe, expect, it } from 'vitest';
import { runDeepCheck, runFetchRepo, runVisionCheck } from '../src/app/lib/optInChecks';

describe('Opt-in Deep Check, Vision Check & Repo Mode (Demo Mode fallbacks)', () => {
  it('detects contextual names, health details, and confidential phrases in Demo Deep Check', async () => {
    const res = await runDeepCheck('demo', {
      text: 'Customer: Alex Rivera has a diabetes diagnosis and saw the unreleased roadmap.',
    });
    expect(res.executionMode).toBe('demo');
    expect(res.spans.some((s) => s.category === 'person_name' && s.text === 'Alex Rivera')).toBe(
      true,
    );
    expect(res.spans.some((s) => s.category === 'health_detail')).toBe(true);
    expect(res.spans.some((s) => s.category === 'business_confidential')).toBe(true);
  });

  it('returns clearly labelled Demo Mode output for Vision Check and Repo Mode', async () => {
    const vision = await runVisionCheck('demo', {
      imageBase64: 'data:image/png;base64,AAAA',
      mimeType: 'image/png',
    });
    expect(vision.executionMode).toBe('demo');
    expect(vision.notice).toContain('DEMO MODE');

    const repo = await runFetchRepo('demo', {
      repoUrl: 'https://github.com/acme-demo/sample-ai-bot',
    });
    expect(repo.executionMode).toBe('demo');
    expect(repo.candidates.length).toBeGreaterThan(0);
  });
});
