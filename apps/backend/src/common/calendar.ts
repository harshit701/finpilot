/**
 * Calendar-date rules, defined once (Story 3.6): dates are YYYY-MM-DD with
 * no time component, "today" and period boundaries are computed in IST, and
 * weeks start on Monday. Every feature that needs a boundary imports it from
 * here rather than re-deriving it.
 */

/** Earliest date an entry may carry; people log history, but not from 1970. */
export const MIN_TXN_DATE = '2000-01-01';

const IST_OFFSET_MINUTES = 5 * 60 + 30;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

/** Today's calendar date in IST, as YYYY-MM-DD. */
export function todayInIST(now: Date = new Date()): string {
  return new Date(now.getTime() + IST_OFFSET_MINUTES * 60_000)
    .toISOString()
    .slice(0, 10);
}

/** True for a real calendar date in strict YYYY-MM-DD form (no 2025-02-30). */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const parsed = new Date(Date.UTC(y, mo - 1, d));
  return (
    parsed.getUTCFullYear() === y &&
    parsed.getUTCMonth() === mo - 1 &&
    parsed.getUTCDate() === d
  );
}

/** A calendar date as the UTC-midnight Date that Prisma's @db.Date expects. */
export function toDateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/** The inverse of toDateOnly. */
export function fromDateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** Monday of the week containing the given date. */
export function startOfWeek(value: string): string {
  const date = toDateOnly(value);
  const sinceMonday = (date.getUTCDay() + 6) % 7;
  return fromDateOnly(new Date(date.getTime() - sinceMonday * DAY_MS));
}

export function startOfMonth(value: string): string {
  return `${value.slice(0, 7)}-01`;
}

export function endOfMonth(value: string): string {
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  return fromDateOnly(new Date(Date.UTC(year, month, 0)));
}

export function daysInMonth(value: string): number {
  return Number(endOfMonth(value).slice(8, 10));
}

export function addDays(value: string, days: number): string {
  return fromDateOnly(new Date(toDateOnly(value).getTime() + days * DAY_MS));
}

/** Whole days from a to b, both inclusive when b >= a. */
export function daysBetweenInclusive(a: string, b: string): number {
  return (
    Math.round((toDateOnly(b).getTime() - toDateOnly(a).getTime()) / DAY_MS) + 1
  );
}

export type Period = 'week' | 'month' | 'year';

export interface PeriodRange {
  from: string;
  to: string;
  days: number;
}

/**
 * The single definition of a period. The dashboard, filters and comparisons
 * all use this, so they cannot disagree about where a week or month starts.
 */
export function periodRange(period: Period, anchor: string): PeriodRange {
  let from: string;
  let to: string;
  if (period === 'week') {
    from = startOfWeek(anchor);
    to = addDays(from, 6);
  } else if (period === 'month') {
    from = startOfMonth(anchor);
    to = endOfMonth(anchor);
  } else {
    const year = anchor.slice(0, 4);
    from = `${year}-01-01`;
    to = `${year}-12-31`;
  }
  return { from, to, days: daysBetweenInclusive(from, to) };
}

/** Any date inside the period before or after the one containing anchor. */
export function shiftPeriod(
  period: Period,
  anchor: string,
  direction: -1 | 1,
): string {
  const { from, to } = periodRange(period, anchor);
  // Stepping from the edge of the range lands cleanly in the neighbour,
  // whatever the month lengths or leap years.
  return direction === -1 ? addDays(from, -1) : addDays(to, 1);
}
