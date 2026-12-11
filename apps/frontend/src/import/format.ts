import type { DateFormat } from '../api/imports';

export const DATE_FORMAT_LABELS: Record<DateFormat, string> = {
  YMD: 'Year first (2026-12-31)',
  DMY: 'Day first (31/12/2026)',
  MDY: 'Month first (12/31/2026)',
  DMY_TEXT: 'Day and month name (31 Dec 2026)',
  MDY_TEXT: 'Month name first (Dec 31, 2026)',
  YYYYMMDD: 'Digits only (20261231)',
  SERIAL: 'Spreadsheet date number',
};

export const DATE_FORMATS = Object.keys(DATE_FORMAT_LABELS) as DateFormat[];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * How a numeric date such as "03/04/2026" would read day-first or month-first,
 * written out in words so the difference is unmistakable. Display only: the
 * server does the real reading. Null when the text does not fit the format.
 */
export function exampleDate(text: string, format: 'DMY' | 'MDY'): string | null {
  const m = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4}|\d{2})/.exec(text.trim());
  if (!m) return null;
  const day = Number(format === 'DMY' ? m[1] : m[2]);
  const month = Number(format === 'DMY' ? m[2] : m[1]);
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const real = new Date(Date.UTC(year, month - 1, day));
  if (real.getUTCMonth() !== month - 1) return null;
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

/** "5 MB" style label for a byte count. */
export function sizeLabel(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${Math.round((bytes / 1024 / 1024) * 10) / 10} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Whole-number percentage for a progress bar, clamped to 0 to 100. */
export function percent(fraction: number): number {
  if (!Number.isFinite(fraction)) return 0;
  return Math.min(100, Math.max(0, Math.round(fraction * 100)));
}
