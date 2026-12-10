import JSZip from 'jszip';
import { APP_CONFIG } from '../../config';
import { detectSensitiveData, type Finding } from '../../engine';

export interface ZipRiskyEntry {
  path: string;
  reason: string;
}

export interface ZipFileFindingSummary {
  path: string;
  findings: Finding[];
}

export interface ZipInspectionReport {
  status: 'inspected' | 'could_not_inspect';
  errorReason?: string;
  fileCount: number;
  totalUncompressedBytes: number;
  riskyEntries: ZipRiskyEntry[];
  fileFindings: ZipFileFindingSummary[];
}

const RISKY_NAME_RULES: Array<{ test: (path: string) => boolean; reason: string }> = [
  { test: (p) => /(?:^|\/)\.git(?:\/|$)/i.test(p), reason: 'Contains .git repository metadata' },
  { test: (p) => /(?:^|\/)\.env(?:\..+)?$/i.test(p), reason: 'Environment secret file (.env)' },
  { test: (p) => /(?:^|\/)id_(?:rsa|ed25519|ecdsa|dsa)(?:\.pub)?$/i.test(p), reason: 'SSH key file' },
  { test: (p) => /\.(?:pem|key|p12|pfx|jks|keystore)$/i.test(p), reason: 'Private key or keystore file' },
  {
    test: (p) => /(?:^|\/).*credentials.*\.(?:json|ya?ml|xml|txt|ini|conf)$/i.test(p),
    reason: 'Credentials configuration file',
  },
  { test: (p) => /(?:^|\/)\.npmrc$|\/?\.pypirc$/i.test(p), reason: 'Package registry auth file' },
];

const TEXT_EXT_RE =
  /\.(?:txt|md|env|json|ya?ml|toml|ini|conf|cfg|csv|tsv|log|js|jsx|ts|tsx|py|rb|go|rs|java|php|sh|bash|zsh|sql|xml|html|css|tf|tfvars)$/i;

export function isRiskyZipPath(path: string): string | null {
  for (const rule of RISKY_NAME_RULES) {
    if (rule.test(path)) return rule.reason;
  }
  return null;
}

export interface ZipLimits {
  maxTotalBytes: number;
  maxFiles: number;
  maxCompressionRatio: number;
}

export async function inspectZipBuffer(
  buffer: ArrayBuffer | Uint8Array,
  limits: ZipLimits = APP_CONFIG.zipLimits,
): Promise<ZipInspectionReport> {
  const byteLength = buffer instanceof ArrayBuffer ? buffer.byteLength : buffer.byteLength;
  if (byteLength > limits.maxTotalBytes) {
    return {
      status: 'could_not_inspect',
      errorReason: `Could not inspect: archive exceeds ${Math.round(limits.maxTotalBytes / (1024 * 1024))} MB limit.`,
      fileCount: 0,
      totalUncompressedBytes: byteLength,
      riskyEntries: [],
      fileFindings: [],
    };
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    const isEncrypted = /encrypt|password|aes/i.test(msg);
    return {
      status: 'could_not_inspect',
      errorReason: isEncrypted
        ? 'Could not inspect: archive appears encrypted or password-protected.'
        : 'Could not inspect: archive is malformed or unreadable.',
      fileCount: 0,
      totalUncompressedBytes: 0,
      riskyEntries: [],
      fileFindings: [],
    };
  }

  const entries = Object.values(zip.files).filter((entry) => !entry.dir);
  if (entries.length > limits.maxFiles) {
    return {
      status: 'could_not_inspect',
      errorReason: `Could not inspect: archive contains ${entries.length} files (limit ${limits.maxFiles}).`,
      fileCount: entries.length,
      totalUncompressedBytes: 0,
      riskyEntries: [],
      fileFindings: [],
    };
  }

  const riskyEntries: ZipRiskyEntry[] = [];
  const fileFindings: ZipFileFindingSummary[] = [];
  let totalUncompressedBytes = 0;

  for (const entry of entries) {
    const riskyReason = isRiskyZipPath(entry.name);
    if (riskyReason) {
      riskyEntries.push({ path: entry.name, reason: riskyReason });
    }

    // Check JSZip internal metadata if present for early zip-bomb rejection
    const internalData = (entry as unknown as {
      _data?: { uncompressedSize?: number; compressedSize?: number };
    })._data;

    if (
      internalData &&
      typeof internalData.uncompressedSize === 'number' &&
      typeof internalData.compressedSize === 'number' &&
      internalData.compressedSize > 0
    ) {
      const ratio = internalData.uncompressedSize / internalData.compressedSize;
      if (ratio > limits.maxCompressionRatio && internalData.uncompressedSize > 1024 * 1024) {
        return {
          status: 'could_not_inspect',
          errorReason: `Could not inspect: "${entry.name}" exceeds compression ratio limit (${Math.round(ratio)}x — possible zip bomb).`,
          fileCount: entries.length,
          totalUncompressedBytes,
          riskyEntries,
          fileFindings,
        };
      }
    }

    let bytes: Uint8Array;
    try {
      bytes = await entry.async('uint8array');
    } catch {
      return {
        status: 'could_not_inspect',
        errorReason: `Could not inspect: entry "${entry.name}" could not be decompressed (may be encrypted).`,
        fileCount: entries.length,
        totalUncompressedBytes,
        riskyEntries,
        fileFindings,
      };
    }

    totalUncompressedBytes += bytes.byteLength;
    if (totalUncompressedBytes > limits.maxTotalBytes) {
      return {
        status: 'could_not_inspect',
        errorReason: `Could not inspect: uncompressed contents exceed ${Math.round(limits.maxTotalBytes / (1024 * 1024))} MB safety limit.`,
        fileCount: entries.length,
        totalUncompressedBytes,
        riskyEntries,
        fileFindings,
      };
    }

    const baseName = entry.name.split('/').pop() ?? entry.name;
    const isTextLike = TEXT_EXT_RE.test(baseName) || baseName.startsWith('.env');
    if (isTextLike && bytes.byteLength <= 2 * 1024 * 1024) {
      const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      const findings = detectSensitiveData(text);
      if (findings.length > 0) {
        fileFindings.push({ path: entry.name, findings });
      }
    }
  }

  return {
    status: 'inspected',
    fileCount: entries.length,
    totalUncompressedBytes,
    riskyEntries,
    fileFindings,
  };
}
