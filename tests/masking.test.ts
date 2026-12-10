import { describe, expect, it } from 'vitest';
import {
  detectSensitiveData,
  maskFindings,
  maskSingleFinding,
  restorePlaceholders,
  SAMPLE_MESSAGE_WITH_SECRETS,
} from '../src/engine';

describe('Masking & Restore round-trips', () => {
  it('masks all findings into placeholders and restores AI reply accurately', () => {
    const original =
      'Please email alex.fake@example.test with key sk-proj-FAKE00000000000000000000000000.';
    const findings = detectSensitiveData(original);
    expect(findings.length).toBe(2);

    const { result, map } = maskFindings(original, findings);
    expect(result.maskedText).not.toContain('alex.fake@example.test');
    expect(result.maskedText).not.toContain('sk-proj-FAKE00000000000000000000000000');
    expect(result.maskedText).toContain('[EMAIL_1]');
    expect(result.maskedText).toContain('[KEY_2]');

    // Re-scanning masked text should find 0 items
    expect(detectSensitiveData(result.maskedText)).toHaveLength(0);

    // Simulated AI reply echoing placeholders
    const aiReply = 'Sure! Send the request to [EMAIL_1] using token [KEY_2].';
    const restored = restorePlaceholders(aiReply, map);
    expect(restored.restoredCount).toBe(2);
    expect(restored.restoredText).toBe(
      'Sure! Send the request to alex.fake@example.test using token sk-proj-FAKE00000000000000000000000000.',
    );
  });

  it('reuses placeholders for repeated identical values across single-item masks', () => {
    const text = 'Contact a.fake@example.test or cc a.fake@example.test.';
    const findings = detectSensitiveData(text);
    const first = maskSingleFinding(text, findings[0]!);
    expect(first.result.maskedText).toBe('Contact [EMAIL_1] or cc a.fake@example.test.');

    const secondFindings = detectSensitiveData(first.result.maskedText);
    const second = maskSingleFinding(first.result.maskedText, secondFindings[0]!, first.map);
    expect(second.result.maskedText).toBe('Contact [EMAIL_1] or cc [EMAIL_1].');
  });

  it('masks every sensitive item in the built-in fake secret sample', () => {
    const findings = detectSensitiveData(SAMPLE_MESSAGE_WITH_SECRETS);
    expect(findings.length).toBeGreaterThanOrEqual(7);
    const { result } = maskFindings(SAMPLE_MESSAGE_WITH_SECRETS, findings);
    expect(detectSensitiveData(result.maskedText)).toHaveLength(0);
  });
});
