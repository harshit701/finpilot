import { fromDateOnly } from '../common/calendar';

/**
 * Story 4.3, settled 7 August: per-fact intervals. Money set aside and
 * regular obligations move quickly (3 months); insurance status rarely
 * changes (12 months).
 */
export const STALENESS_MONTHS = {
  healthCover: 12,
  termCover: 12,
  savedMinor: 3,
  obligations: 3,
} as const;

export type DeclaredFact = keyof typeof STALENESS_MONTHS;

/** Adds calendar months to a YYYY-MM-DD date, clamping to the month's end. */
export function addMonths(date: string, months: number): string {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7)) - 1 + months;
  const d = Number(date.slice(8, 10));
  const year = y + Math.floor(m / 12);
  const month = ((m % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return fromDateOnly(new Date(Date.UTC(year, month, Math.min(d, lastDay))));
}

/** The IST calendar date an instant falls on. */
export function istDate(instant: Date): string {
  return fromDateOnly(new Date(instant.getTime() + 330 * 60_000));
}

/**
 * A fact is aged once it is more than its interval old, counted in IST
 * calendar dates. An aged fact is still used; this only lets the wording
 * acknowledge it may have changed.
 */
export function isAged(
  fact: DeclaredFact,
  answeredAt: Date | null,
  today: string,
): boolean {
  if (!answeredAt) return false;
  const threshold = addMonths(istDate(answeredAt), STALENESS_MONTHS[fact]);
  return today > threshold;
}
