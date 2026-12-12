/**
 * Keeps secrets and personal records out of logs (Story 9.7). Two layers:
 * object keys that name a secret are replaced wholesale, and free text is
 * scrubbed for the shapes a secret takes when it has been pasted into a
 * message (a JWT, a bearer header, a token in a link, a password pair).
 */

export const REDACTED = '[redacted]';

/** Keys whose values are never logged, whatever they hold. */
const SECRET_KEY =
  /pass(word)?|secret|token|authorization|cookie|api[-_]?key|link|otp|hash/i;

/** Keys that make up a monetary or personal record; logged as a marker only. */
const RECORD_KEY =
  /^(amount|amountMinor|[a-z]+AmountMinor|note|merchant|email)$/i;

const TEXT_PATTERNS: [RegExp, string][] = [
  // JSON web tokens, wherever they appear.
  [/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, REDACTED],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${REDACTED}`],
  // ?token=..., &refresh_token=..., token: abc
  [/\b([A-Za-z_]*token)(=|":\s*"|:\s*)[^&\s"',}]+/gi, `$1$2${REDACTED}`],
  [/\b(pass(?:word)?|secret)(=|":\s*"|:\s*)[^&\s"',}]+/gi, `$1$2${REDACTED}`],
  // An emailed link: the whole URL goes, not only its token.
  [/https?:\/\/\S*(?:reset|verify)\S*/gi, REDACTED],
  // Addresses are personal data and are never needed to diagnose anything.
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]'],
];

export function redactText(text: string): string {
  return TEXT_PATTERNS.reduce((out, [re, to]) => out.replace(re, to), text);
}

export function redact(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return redactText(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth > 5) return '[truncated]';
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return { name: value.name, stack: frames(value.stack) };
  }

  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_KEY.test(key) || RECORD_KEY.test(key)) out[key] = REDACTED;
    else out[key] = redact(v, depth + 1);
  }
  return out;
}

/**
 * The call frames of a stack, without its message line: an error message can
 * quote the data that caused it (a database error echoing a row), so only the
 * location is kept.
 */
export function frames(stack: string | undefined): string[] {
  if (!stack) return [];
  return stack
    .split('\n')
    .filter((line) => /^\s+at\s/.test(line))
    .slice(0, 12)
    .map((line) => redactText(line.trim()));
}
