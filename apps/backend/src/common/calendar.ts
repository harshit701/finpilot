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
