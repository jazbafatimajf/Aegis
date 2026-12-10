import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { inspectZipBuffer, isRiskyZipPath } from '../src/app/lib/zipInspector';

describe('Zip Inspector safety limits & secret scanning', () => {
  it('flags risky filenames (.env, id_rsa, *.pem, .git, credentials)', () => {
    expect(isRiskyZipPath('.env')).toBeTruthy();
    expect(isRiskyZipPath('deploy/.env.production')).toBeTruthy();
    expect(isRiskyZipPath('keys/id_rsa')).toBeTruthy();
    expect(isRiskyZipPath('certs/server.pem')).toBeTruthy();
    expect(isRiskyZipPath('.git/config')).toBeTruthy();
    expect(isRiskyZipPath('config/credentials.json')).toBeTruthy();
    expect(isRiskyZipPath('src/index.ts')).toBeNull();
  });

  it('scans valid zip entries and detects embedded fake secrets', async () => {
    const zip = new JSZip();
    zip.file('.env', 'OPENAI_API_KEY=sk-proj-FAKE00000000000000000000000000\n');
    zip.file('notes.txt', 'Customer fake email: test.fake@example.test');
    const buf = await zip.generateAsync({ type: 'arraybuffer' });

    const report = await inspectZipBuffer(buf);
    expect(report.status).toBe('inspected');
    expect(report.fileCount).toBe(2);
    expect(report.riskyEntries).toHaveLength(1);
    expect(report.fileFindings).toHaveLength(2);
  });

  it('returns could_not_inspect when file count or size limit is exceeded', async () => {
    const zip = new JSZip();
    for (let i = 0; i < 6; i++) {
      zip.file(`file-${i}.txt`, 'clean text');
    }
    const buf = await zip.generateAsync({ type: 'arraybuffer' });

    const tooManyFiles = await inspectZipBuffer(buf, {
      maxTotalBytes: 50 * 1024 * 1024,
      maxFiles: 5,
      maxCompressionRatio: 100,
    });
    expect(tooManyFiles.status).toBe('could_not_inspect');
    expect(tooManyFiles.errorReason).toContain('Could not inspect');

    const tooBig = await inspectZipBuffer(buf, {
      maxTotalBytes: 10,
      maxFiles: 500,
      maxCompressionRatio: 100,
    });
    expect(tooBig.status).toBe('could_not_inspect');
  });

  it('returns could_not_inspect for malformed zip bytes', async () => {
    const junk = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const report = await inspectZipBuffer(junk);
    expect(report.status).toBe('could_not_inspect');
    expect(report.errorReason).toContain('Could not inspect');
  });
});
