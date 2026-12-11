import type { Period } from '../../../common/calendar';
import { formatDayShort, formatMonthYear } from '../../../common/format';

/** "1 Dec to 11 Dec", carrying a year only when it differs from today's. */
export function windowText(from: string, to: string, today: string): string {
  const year = today.slice(0, 4);
  return `${formatDayShort(from, year)} to ${formatDayShort(to, year)}`;
}

/** The name of a finished period as a phrase that follows "in": "December 2026", "the week of 7 Dec", "2026". */
export function periodName(
  period: Period,
  from: string,
  today: string,
): string {
  if (period === 'month') return formatMonthYear(from);
  if (period === 'year') return from.slice(0, 4);
  return `the week of ${formatDayShort(from, today.slice(0, 4))}`;
}

/** The middle of three values: one unusual period cannot move it. */
export function medianOfThree(a: number, b: number, c: number): number {
  return [a, b, c].sort((x, y) => x - y)[1];
}

/** Categories that are fixed by nature are not a "movement" worth pointing out. */
export const FIXED_DEFAULT_KEYS = new Set(['rent', 'loans_emis']);

/** Minimum change, in paise, before a movement is worth saying (₹1,000). */
export const MIN_MOVEMENT_MINOR = 100_000;
