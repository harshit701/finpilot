import { createHash } from 'node:crypto';

/**
 * Description handling shared by grouping (Story 5.6) and duplicate
 * detection (Story 5.5). Deliberately plain: exact-prefix matching after the
 * noise banks append is removed. Fuzzier matching is earned only if this
 * proves too coarse against real statements.
 */
const PREFIX_CHARS = 18;

/** A token that is a reference number, a date piece or a long identifier. */
function isNoise(token: string): boolean {
  if (/\d{3,}/.test(token)) return true;
  if (/^(?:ref|utr|rrn|txn|trn|chq|id)\d*$/.test(token)) return true;
  return token.length >= 14;
}

export function descriptionTokens(text: string | null | undefined): string[] {
  if (!text) return [];
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t !== '' && !isNoise(t));
}

/** The description with transaction-specific noise removed. */
export function normaliseDescription(text: string | null | undefined): string {
  return descriptionTokens(text).join(' ');
}

/** The grouping key: the normalised words up to a fixed length. */
export function groupPrefix(text: string | null | undefined): string {
  const tokens = descriptionTokens(text);
  const out: string[] = [];
  let len = 0;
  for (const t of tokens) {
    const next = len + (out.length ? 1 : 0) + t.length;
    if (out.length > 0 && next > PREFIX_CHARS) break;
    out.push(t);
    len = next;
  }
  return out.join(' ');
}

/** 0 to 1. Shared words, with containment counted as a strong match. */
export function similarity(
  a: string | null | undefined,
  b: string | null | undefined,
): number {
  const x = new Set(descriptionTokens(a));
  const y = new Set(descriptionTokens(b));
  if (x.size === 0 || y.size === 0) return 0;
  let shared = 0;
  for (const t of x) if (y.has(t)) shared++;
  const jaccard = shared / (x.size + y.size - shared);
  const smaller = Math.min(x.size, y.size);
  return shared === smaller ? Math.max(jaccard, 0.85) : jaccard;
}

/** Identifies one incoming row, so an earlier answer about it can be found. */
export function rowKey(
  date: string,
  amountMinor: number,
  direction: string,
  description: string | null,
  occurrence: number,
): string {
  return createHash('sha1')
    .update(
      `${date}|${amountMinor}|${direction}|${normaliseDescription(description)}|${occurrence}`,
    )
    .digest('hex');
}

/** Opening and closing balances, totals: lines that are not transactions. */
export function looksLikeBalanceLine(text: string | null | undefined): boolean {
  if (!text) return false;
  return /^\s*(opening|closing|brought forward|carried forward|b\/f|c\/f|balance|total|grand total|statement total)\b/i.test(
    text,
  );
}

/** How alike two descriptions must be to count as the strong signal. */
export const SIMILAR = 0.6;
export const WITHIN_FILE_SIMILAR = 0.7;
