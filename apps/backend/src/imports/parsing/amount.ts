import { MAX_AMOUNT_MINOR } from '../../common/money';

/**
 * Exact amount reading for statement files. No floating point at any step:
 * the text is split into whole and fractional digits and recombined as an
 * integer number of paise. Anything that cannot be read exactly is reported
 * with a specific reason, never guessed or rounded.
 */
export type AmountReading =
  | {
      ok: true;
      /** Always zero or positive; the sign is reported separately. */
      minor: number;
      negative: boolean;
      /** "DR" or "CR" when the cell itself carried a direction marker. */
      marker: 'DR' | 'CR' | null;
    }
  | {
      ok: false;
      reason: AmountProblem;
      message: string;
      /** Known even when the figure is not, so direction is not lost. */
      sign?: { negative: boolean; marker: 'DR' | 'CR' | null };
    };

export type AmountProblem =
  | 'blank'
  | 'not_a_number'
  | 'excess_decimals'
  | 'decimal_comma'
  | 'bad_grouping'
  | 'other_currency'
  | 'too_large';

/** Spaces of every kind, including no-break and thin spaces. */
const SPACES = /\s+/g;

/** Western (1,234,567) or Indian (12,34,567) grouping, nothing else. */
function validGrouping(whole: string): boolean {
  if (!whole.includes(',')) return /^\d+$/.test(whole);
  const parts = whole.split(',');
  if (parts.some((p) => !/^\d+$/.test(p))) return false;
  const first = parts[0];
  const rest = parts.slice(1);
  if (first.length < 1 || first.length > 3) return false;
  // Western: every group after the first has three digits.
  if (rest.every((p) => p.length === 3)) return true;
  // Indian: the last group has three digits, the ones before it have two.
  const last = rest[rest.length - 1];
  const middle = rest.slice(0, -1);
  return last.length === 3 && middle.every((p) => p.length === 2);
}

/** Text of a cell value; anything that is not text or a number is blank. */
export function asText(input: unknown): string {
  if (typeof input === 'string') return input;
  if (typeof input === 'number' || typeof input === 'bigint')
    return String(input);
  return '';
}

export function readAmount(input: unknown): AmountReading {
  if (input === null || input === undefined) {
    return { ok: false, reason: 'blank', message: 'No amount in this row.' };
  }
  let text = asText(input).replace(SPACES, ' ').trim();
  if (text === '' || text === '-' || text === '--') {
    return { ok: false, reason: 'blank', message: 'No amount in this row.' };
  }

  let negative = false;
  let marker: 'DR' | 'CR' | null = null;

  // Trailing Dr / Cr marker, as printed by some banks ("1,250.00 Cr").
  const mk = /\s*\b(dr|cr)\.?$/i.exec(text);
  if (mk) {
    marker = mk[1].toUpperCase() as 'DR' | 'CR';
    text = text.slice(0, mk.index).trim();
  }

  // Bracketed negatives: (1,234.50).
  const bracket = /^\((.*)\)$/.exec(text);
  if (bracket) {
    negative = true;
    text = bracket[1].trim();
  }

  // Leading or trailing minus, including the typographic minus sign.
  text = text.replace(/[−–—]/g, '-');
  if (text.startsWith('-')) {
    negative = true;
    text = text.slice(1).trim();
  } else if (text.endsWith('-')) {
    negative = true;
    text = text.slice(0, -1).trim();
  }
  if (text.startsWith('+')) text = text.slice(1).trim();

  // Rupee markers only. Any other currency is a problem, not a silent rupee.
  const rupee = /^(?:₹|rs\.?|inr)\s*/i;
  const rupeeTail = /\s*(?:₹|rs\.?|inr)$/i;
  if (rupee.test(text)) text = text.replace(rupee, '');
  else if (rupeeTail.test(text)) text = text.replace(rupeeTail, '');
  // A minus can also follow the symbol: "₹-250".
  if (text.startsWith('-')) {
    negative = true;
    text = text.slice(1).trim();
  }

  if (/[$€£¥]/.test(text) || /^(usd|eur|gbp)\b/i.test(text)) {
    return {
      ok: false,
      reason: 'other_currency',
      message: 'This amount is in a currency other than rupees.',
    };
  }

  text = text.replace(/ /g, '');
  if (text === '') {
    return { ok: false, reason: 'blank', message: 'No amount in this row.' };
  }
  if (!/^[\d,.]+$/.test(text)) {
    return {
      ok: false,
      reason: 'not_a_number',
      message: 'This amount could not be read as a number.',
    };
  }

  const dot = text.indexOf('.');
  if (dot !== text.lastIndexOf('.')) {
    return {
      ok: false,
      reason: 'not_a_number',
      message: 'This amount could not be read as a number.',
    };
  }
  const whole = dot === -1 ? text : text.slice(0, dot);
  let fraction = dot === -1 ? '' : text.slice(dot + 1);

  // "1.234,56" or "12,5": a comma as the decimal mark is not supported, and
  // reading it as grouping would silently change the amount.
  if (fraction.includes(',')) {
    return {
      ok: false,
      reason: 'decimal_comma',
      message:
        'This amount uses a comma as the decimal mark, which is not supported. Enter it with a full stop, like 1234.56.',
    };
  }
  if (dot === -1 && /,\d{1,2}$/.test(text)) {
    return {
      ok: false,
      reason: 'decimal_comma',
      message:
        'This amount uses a comma as the decimal mark, which is not supported. Enter it with a full stop, like 1234.56.',
    };
  }
  if (whole === '' && fraction === '') {
    return {
      ok: false,
      reason: 'not_a_number',
      message: 'This amount could not be read as a number.',
    };
  }
  if (whole !== '' && !validGrouping(whole)) {
    return {
      ok: false,
      reason: 'bad_grouping',
      message: 'The commas in this amount are not in a recognised pattern.',
    };
  }

  // Extra decimal digits are accepted only when they are all zeros, because
  // 12.500 is exactly 12.50. Anything else is never rounded.
  if (fraction.length > 2) {
    const extra = fraction.slice(2);
    if (!/^0+$/.test(extra)) {
      return {
        ok: false,
        reason: 'excess_decimals',
        sign: { negative, marker },
        message:
          'This amount has more than two decimal places. It has not been rounded.',
      };
    }
    fraction = fraction.slice(0, 2);
  }

  const digits = whole.replace(/,/g, '').replace(/^0+(?=\d)/, '') || '0';
  if (digits.length > 13) {
    return {
      ok: false,
      reason: 'too_large',
      message: 'This amount is larger than this app can record.',
    };
  }
  const minorBig = BigInt(digits) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (minorBig > BigInt(MAX_AMOUNT_MINOR)) {
    return {
      ok: false,
      reason: 'too_large',
      message: 'This amount is larger than this app can record.',
    };
  }
  return { ok: true, minor: Number(minorBig), negative, marker };
}
