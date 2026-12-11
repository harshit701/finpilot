import { daysBetweenInclusive, addDays } from '../common/calendar';
import { divideRounded } from '../common/money';

/**
 * Story 6.5 thresholds. They describe the DATA ("this looks sparse next to
 * what you told us"), never the person, and they are deliberately generous so
 * a person with genuinely low spending is not told otherwise.
 */
/** Fewer days of history than this is simply a new account: nothing is raised. */
export const MIN_HISTORY_DAYS = 7;
/** Logged spending below this share of the prorated stated income is "much lower". */
export const LOW_SPEND_SHARE_PERCENT = 25;
/** This many days in a row with no entry at all is a stretch worth mentioning. */
export const GAP_DAYS = 10;

export type CompletenessStatus =
  /** Too little history, or nothing in the window, to say anything. */
  | 'not_assessed'
  /** Assessed; nothing stood out. This is not a claim that the data is complete. */
  | 'no_signal'
  | 'may_be_incomplete';

export type IncomeBasis =
  /** No income declared: the income comparison is not made, and not pretended. */
  | 'not_declared'
  | 'declared_regular'
  /** The profile says income varies, so a monthly figure means less. */
  | 'declared_irregular';

export type CompletenessReason =
  | {
      code: 'spending_low_against_income';
      spentMinor: number;
      statedMonthlyIncomeMinor: number;
      days: number;
    }
  | { code: 'logging_gap'; from: string; to: string; days: number };

export interface CompletenessInput {
  today: string;
  /** Earliest live transaction date for the user, or null if none. */
  earliestDate: string | null;
  /** The part of the period that can hold entries: clipped to history and today. */
  window: { from: string; to: string } | null;
  /** Logged spending (expense total) inside the window, in paise. */
  spentMinor: number;
  /** Distinct dates inside the window that have at least one live entry. */
  activeDates: string[];
  monthlyIncomeMinor: number | null;
  incomeRegularity: 'REGULAR' | 'IRREGULAR' | null;
}

export interface Assessment {
  status: CompletenessStatus;
  incomeBasis: IncomeBasis;
  reasons: CompletenessReason[];
}

/** The longest run of dates in [from, to] that have no entry. */
export function longestGap(
  from: string,
  to: string,
  activeDates: string[],
): { from: string; to: string; days: number } | null {
  const dates = [...new Set(activeDates)].sort();
  let best: { from: string; to: string; days: number } | null = null;
  const consider = (gapFrom: string, gapTo: string) => {
    if (gapTo < gapFrom) return;
    const days = daysBetweenInclusive(gapFrom, gapTo);
    if (!best || days > best.days) best = { from: gapFrom, to: gapTo, days };
  };

  let cursor = from;
  for (const d of dates) {
    consider(cursor, addDays(d, -1));
    cursor = addDays(d, 1);
  }
  consider(cursor, to);
  return best;
}

/** Pure: no clock, no database. Everything it needs is passed in. */
export function assessCompleteness(input: CompletenessInput): Assessment {
  const incomeBasis: IncomeBasis =
    input.monthlyIncomeMinor && input.monthlyIncomeMinor > 0
      ? input.incomeRegularity === 'IRREGULAR'
        ? 'declared_irregular'
        : 'declared_regular'
      : 'not_declared';

  // A brand-new account, or a window with nothing to look at: of course the
  // picture is thin, so nothing is raised.
  if (
    !input.earliestDate ||
    !input.window ||
    daysBetweenInclusive(input.earliestDate, input.today) < MIN_HISTORY_DAYS
  ) {
    return { status: 'not_assessed', incomeBasis, reasons: [] };
  }

  const { from, to } = input.window;
  const days = daysBetweenInclusive(from, to);
  if (days < MIN_HISTORY_DAYS) {
    return { status: 'not_assessed', incomeBasis, reasons: [] };
  }

  const reasons: CompletenessReason[] = [];

  if (incomeBasis !== 'not_declared' && input.monthlyIncomeMinor) {
    // Stated monthly income spread over the days in the window (integer paise).
    const expected = divideRounded(input.monthlyIncomeMinor * 12 * days, 365);
    if (
      expected > 0 &&
      input.spentMinor * 100 < expected * LOW_SPEND_SHARE_PERCENT
    ) {
      reasons.push({
        code: 'spending_low_against_income',
        spentMinor: input.spentMinor,
        statedMonthlyIncomeMinor: input.monthlyIncomeMinor,
        days,
      });
    }
  }

  const gap = longestGap(from, to, input.activeDates);
  if (gap && gap.days >= GAP_DAYS) {
    reasons.push({ code: 'logging_gap', ...gap });
  }

  return {
    status: reasons.length > 0 ? 'may_be_incomplete' : 'no_signal',
    incomeBasis,
    reasons,
  };
}
