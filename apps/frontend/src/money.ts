/** Parses a rupee string like "60,000.50" into integer paise without floats. */
export function rupeesToPaise(input: string): number | null {
  const cleaned = input.replace(/[,\s₹]/g, '');
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0') || 0);
}

export function paiseToRupees(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const rest = paise % 100;
  return rest === 0 ? String(rupees) : `${rupees}.${String(rest).padStart(2, '0')}`;
}

/** Largest amount an entry may carry, in paise. Mirrors the backend bound. */
export const MAX_AMOUNT_MINOR = 10_000_000_000_000;

export type AmountResult = { ok: true; paise: number } | { ok: false; message: string };

/**
 * Reads what a person typed into an amount box. A currency symbol, thousands
 * separators (Indian or western grouping) and stray spaces are normalised
 * rather than rejected. More than two decimal places is rejected, never
 * rounded. No floating point is involved at any step.
 */
export function parseAmount(input: string): AmountResult {
  const text = input
    .trim()
    .replace(/^(₹|rs\.?|inr)\s*/i, '')
    .replace(/[,\s_]/g, '');

  if (text === '') return { ok: false, message: 'Enter an amount.' };

  if (text.startsWith('-')) {
    return {
      ok: false,
      message: 'Enter the amount without a minus sign. The kind of entry sets which way the money moved.',
    };
  }

  const match = /^(\d*)(?:\.(\d*))?$/.exec(text);
  if (!match || (match[1] === '' && (match[2] ?? '') === '')) {
    return { ok: false, message: 'Use digits only, like 250 or 1,250.50.' };
  }

  const whole = match[1] || '0';
  const fraction = match[2] ?? '';

  if (fraction.length > 2) {
    return {
      ok: false,
      message: 'Amounts go to two decimal places at most, like 250.75. It has not been rounded.',
    };
  }

  const digits = whole.replace(/^0+(?=\d)/, '');
  if (digits.length > 12) {
    return { ok: false, message: 'That is more than this app can record.' };
  }

  const paise = Number(digits) * 100 + Number(fraction.padEnd(2, '0'));
  if (paise === 0) {
    return { ok: false, message: 'An amount needs to be more than zero.' };
  }
  if (paise > MAX_AMOUNT_MINOR) {
    return { ok: false, message: 'That is more than this app can record.' };
  }
  return { ok: true, paise };
}

/** Display only: ₹1,23,456.50 in Indian grouping. Never feeds a calculation. */
export function formatRupees(paise: number): string {
  const whole = Math.floor(paise / 100).toString();
  const rest = paise % 100;
  const last3 = whole.slice(-3);
  const head = whole.slice(0, -3);
  const grouped = head ? `${head.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return `₹${grouped}${rest === 0 ? '' : `.${String(rest).padStart(2, '0')}`}`;
}
