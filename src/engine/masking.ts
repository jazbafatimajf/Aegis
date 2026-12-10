import type { Finding, MaskEntry, MaskResult } from './contracts';

/**
 * Replaces detected spans with reversible placeholders such as [EMAIL_1], [KEY_2],
 * preserving an in-memory map for restoring AI replies back to original values.
 */
export function maskFindings(
  text: string,
  findings: Finding[],
  existingMap?: ReadonlyMap<string, MaskEntry>,
): { result: MaskResult; map: Map<string, MaskEntry> } {
  const map = new Map<string, MaskEntry>(existingMap ?? []);
  if (findings.length === 0) {
    return {
      result: { maskedText: text, entries: [], count: 0 },
      map,
    };
  }

  // Build reverse lookup from original value -> existing placeholder
  const originalToPlaceholder = new Map<string, string>();
  let highestNum = 0;
  for (const entry of map.values()) {
    originalToPlaceholder.set(entry.original, entry.placeholder);
    const numMatch = /_(\d+)\]$/.exec(entry.placeholder);
    if (numMatch?.[1]) {
      highestNum = Math.max(highestNum, Number(numMatch[1]));
    }
  }

  const sorted = [...findings].sort((a, b) => a.start - b.start);
  let output = '';
  let cursor = 0;
  const appliedEntries: MaskEntry[] = [];

  for (const finding of sorted) {
    if (finding.start < cursor || finding.end > text.length) continue;

    let placeholder = originalToPlaceholder.get(finding.value);
    if (!placeholder) {
      // Check if finding's default placeholder collides with existing map
      if (!map.has(finding.placeholder)) {
        placeholder = finding.placeholder;
      } else {
        highestNum += 1;
        const prefixMatch = /^\[([A-Z_]+)_\d+\]$/.exec(finding.placeholder);
        const prefix = prefixMatch?.[1] ?? 'ITEM';
        placeholder = `[${prefix}_${highestNum}]`;
      }
      const entry: MaskEntry = {
        placeholder,
        original: finding.value,
        type: finding.type,
        severity: finding.severity,
      };
      map.set(placeholder, entry);
      originalToPlaceholder.set(finding.value, placeholder);
    }

    output += text.slice(cursor, finding.start) + placeholder;
    cursor = finding.end;
    const mapped = map.get(placeholder);
    if (mapped) {
      appliedEntries.push(mapped);
    }
  }

  output += text.slice(cursor);

  return {
    result: {
      maskedText: output,
      entries: appliedEntries,
      count: appliedEntries.length,
    },
    map,
  };
}

export function maskSingleFinding(
  text: string,
  finding: Finding,
  existingMap?: ReadonlyMap<string, MaskEntry>,
): { result: MaskResult; map: Map<string, MaskEntry> } {
  return maskFindings(text, [finding], existingMap);
}

/**
 * Restores placeholders in an AI response using the in-memory mask map.
 * Uses literal string replacement (split/join) to avoid regex injection.
 */
export function restorePlaceholders(
  aiReply: string,
  mapOrEntries: ReadonlyMap<string, MaskEntry> | readonly MaskEntry[],
): { restoredText: string; restoredCount: number } {
  const entries =
    mapOrEntries instanceof Map ? Array.from(mapOrEntries.values()) : [...mapOrEntries];
  if (!aiReply || entries.length === 0) {
    return { restoredText: aiReply, restoredCount: 0 };
  }

  let restoredText = aiReply;
  let restoredCount = 0;

  // Replace longest placeholders first to avoid any prefix ambiguity
  const sorted = [...entries].sort((a, b) => b.placeholder.length - a.placeholder.length);
  for (const entry of sorted) {
    if (restoredText.includes(entry.placeholder)) {
      const parts = restoredText.split(entry.placeholder);
      restoredCount += parts.length - 1;
      restoredText = parts.join(entry.original);
    }
  }

  return { restoredText, restoredCount };
}
