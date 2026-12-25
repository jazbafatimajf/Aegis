import { describe, expect, it } from 'vitest';
import { APP_CONFIG } from '../src/config';

describe('Aegis config', () => {
  it('defines product config and safe defaults', () => {
    expect(APP_CONFIG.name).toBe('Aegis');
    expect(APP_CONFIG.quickAttackCount).toBe(10);
    expect(APP_CONFIG.fullAttackCount).toBe(24);
    expect(APP_CONFIG.maxPromptChars).toBe(8000);
  });
});
