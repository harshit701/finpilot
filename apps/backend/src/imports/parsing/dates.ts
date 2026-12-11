import { isCalendarDate } from '../../common/calendar';
import { asText } from './amount';

/**
 * Date reading for statement files. Every format is spelled out and the
 * rules are explicit:
 *   YMD       2026-12-31, 2026/12/31, 2026.12.31
 *   DMY       31/12/2026, 31-12-2026, 31.12.2026, 31/12/26 (day first)
 *   MDY       12/31/2026, 12-31-2026, 12/31/26 (month first)
 *   DMY_TEXT  31 Dec 2026, 31-Dec-2026, 31-Dec-26
 *   MDY_TEXT  Dec 31, 2026, December 31 2026
 *   YYYYMMDD  20261231
 *   SERIAL    spreadsheet day numbers (45000 is 15 Mar 2023)
 * A two-digit year means 20yy. A time of day after the date is ignored,
 * because a transaction is recorded on a calendar date, not an instant.
 */
export const DATE_FORMATS = [
  'YMD',
  'DMY',
  'MDY',
  'DMY_TEXT',
  'MDY_TEXT',
  'YYYYMMDD',
  'SERIAL',
] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

export const DATE_FORMAT_LABELS: Record<DateFormat, string> = {
  YMD: 'Year first (2026-12-31)',
  DMY: 'Day first (31/12/2026)',
  MDY: 'Month first (12/31/2026)',
  DMY_TEXT: 'Day and month name (31 Dec 2026)',
  MDY_TEXT: 'Month name first (Dec 31, 2026)',
  YYYYMMDD: 'Digits only (20261231)',
  SERIAL: 'Spreadsheet date number',
};

const MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];

function monthFromName(name: string): number | null {
  const idx = MONTHS.indexOf(name.slice(0, 3).toLowerCase());
  if (idx === -1) return null;
  // Accept "Sept" and full names, reject nonsense like "Marvellous".
  const lower = name.toLowerCase();
  const full = [
    'january',
    'february',
    'march',
    'april',
    'may',
    'june',
    'july',
    'august',
    'september',
    'october',
    'november',
    'december',
  ][idx];
  if (lower === MONTHS[idx] || lower === full || lower === 'sept') {
    return idx + 1;
  }
  return null;
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

function build(y: number, m: number, d: number): string | null {
  const text = `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
  return isCalendarDate(text) ? text : null;
}

function fullYear(text: string): number {
  return text.length === 2 ? 2000 + Number(text) : Number(text);
}

/** Drops a trailing time of day: "12/01/2026 14:32:10", "2026-01-12T10:00". */
function stripTime(text: string): string {
  return text
    .replace(
      /[T\s]+\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:\s*[ap]\.?m\.?)?(?:\s*(?:z|[+-]\d{2}:?\d{2}))?$/i,
      '',
    )
    .trim();
}

const SEP = '[\\/\\-.]';

/** Reads one cell as a calendar date in the given format, or null. */
export function readDate(input: unknown, format: DateFormat): string | null {
  if (input === null || input === undefined) return null;
  const text = stripTime(asText(input).trim());
  if (text === '') return null;

  switch (format) {
    case 'YMD': {
      const m = new RegExp(`^(\\d{4})${SEP}(\\d{1,2})${SEP}(\\d{1,2})$`).exec(
        text,
      );
      return m ? build(Number(m[1]), Number(m[2]), Number(m[3])) : null;
    }
    case 'DMY': {
      const m = new RegExp(
        `^(\\d{1,2})${SEP}(\\d{1,2})${SEP}(\\d{4}|\\d{2})$`,
      ).exec(text);
      return m ? build(fullYear(m[3]), Number(m[2]), Number(m[1])) : null;
    }
    case 'MDY': {
      const m = new RegExp(
        `^(\\d{1,2})${SEP}(\\d{1,2})${SEP}(\\d{4}|\\d{2})$`,
      ).exec(text);
      return m ? build(fullYear(m[3]), Number(m[1]), Number(m[2])) : null;
    }
    case 'DMY_TEXT': {
      const m =
        /^(\d{1,2})[\s\-/.]+([A-Za-z]{3,9})\.?[\s\-/.,]+(\d{4}|\d{2})$/.exec(
          text,
        );
      if (!m) return null;
      const month = monthFromName(m[2]);
      return month ? build(fullYear(m[3]), month, Number(m[1])) : null;
    }
    case 'MDY_TEXT': {
      const m =
        /^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4}|\d{2})$/.exec(
          text,
        );
      if (!m) return null;
      const month = monthFromName(m[1]);
      return month ? build(fullYear(m[3]), month, Number(m[2])) : null;
    }
    case 'YYYYMMDD': {
      const m = /^(\d{4})(\d{2})(\d{2})$/.exec(text);
      return m ? build(Number(m[1]), Number(m[2]), Number(m[3])) : null;
    }
    case 'SERIAL': {
      const m = /^(\d{1,7})(?:\.\d+)?$/.exec(text);
      if (!m) return null;
      const serial = Number(m[1]);
      // Day 1 is 1900-01-01 and the spreadsheet's phantom 29 Feb 1900 means
      // 1899-12-30 is the correct zero for every date from March 1900 on.
      if (serial < 61 || serial > 2_958_465) return null;
      const ms = Date.UTC(1899, 11, 30) + serial * 86_400_000;
      return new Date(ms).toISOString().slice(0, 10);
    }
  }
}

export interface FormatCandidate {
  format: DateFormat;
  parsed: number;
}

export interface DateInference {
  /** The format to suggest, or null when it must be asked rather than guessed. */
  format: DateFormat | null;
  /** True when two or more formats read every value equally well. */
  ambiguous: boolean;
  /** Formats that read at least one value, best first. */
  candidates: FormatCandidate[];
  total: number;
  confidence: 'high' | 'medium' | 'low' | 'none';
}

/**
 * Chooses a date format from the whole column, never from the first row. A
 * column where day and month are both 12 or under in every row reads equally
 * well day-first and month-first; that is reported as ambiguous so the person
 * is asked.
 */
export function inferDateFormat(values: unknown[]): DateInference {
  const cells = values.map((v) => asText(v).trim()).filter((v) => v !== '');
  const total = cells.length;
  if (total === 0) {
    return {
      format: null,
      ambiguous: false,
      candidates: [],
      total,
      confidence: 'none',
    };
  }

  const candidates = DATE_FORMATS.map((format) => ({
    format,
    parsed: cells.filter((c) => readDate(c, format) !== null).length,
  }))
    .filter((c) => c.parsed > 0)
    .sort((a, b) => b.parsed - a.parsed);

  if (candidates.length === 0) {
    return {
      format: null,
      ambiguous: false,
      candidates,
      total,
      confidence: 'none',
    };
  }

  const best = candidates[0].parsed;
  const tied = candidates.filter((c) => c.parsed === best);
  const ratio = best / total;
  const confidence = ratio >= 0.98 ? 'high' : ratio >= 0.8 ? 'medium' : 'low';

  if (tied.length > 1) {
    return {
      format: null,
      ambiguous: true,
      candidates,
      total,
      confidence,
    };
  }
  return {
    format: candidates[0].format,
    ambiguous: false,
    candidates,
    total,
    confidence,
  };
}
