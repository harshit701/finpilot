import {
  MIN_TXN_DATE,
  isCalendarDate,
  todayInIST,
} from '../../common/calendar';
import { MAX_AMOUNT_MINOR } from '../../common/money';
import { looksLikeBalanceLine } from './normalise';
import type { Direction, ReadRow } from './row-reader';

export type StagedStatus =
  'READY' | 'NEEDS_ATTENTION' | 'UNUSABLE' | 'EXCLUDED';

export interface Values {
  date: string | null;
  amountMinor: number | null;
  direction: Direction | null;
  description: string | null;
}

export interface Verdict {
  status: StagedStatus;
  reason: string | null;
  /** True when the app, not the person, left the row out. */
  auto: boolean;
}

/** The note on a transaction holds at most this many characters (Story 3.1). */
export const MAX_DESCRIPTION = 200;

const ready: Verdict = { status: 'READY', reason: null, auto: false };

/**
 * The same rules a manually entered transaction meets (Story 3.1), applied to
 * one staged row: a real calendar date in range, a positive whole number of
 * paise, a direction and a note within its length. A row that fails is given
 * its specific reason; nothing is corrected or rounded on the way.
 */
export function judge(
  v: Values,
  opts: {
    readProblem?: ReadRow['problems'][number];
    keepBalanceLines?: boolean;
  } = {},
): Verdict {
  const p = opts.readProblem;
  if (p) {
    return {
      status: p.severity === 'unusable' ? 'UNUSABLE' : 'NEEDS_ATTENTION',
      reason: p.message,
      auto: false,
    };
  }
  if (v.date === null) {
    return {
      status: 'UNUSABLE',
      reason: 'There is no date in this row.',
      auto: false,
    };
  }
  if (v.amountMinor === null) {
    return {
      status: 'UNUSABLE',
      reason: 'There is no amount in this row.',
      auto: false,
    };
  }
  if (!opts.keepBalanceLines && looksLikeBalanceLine(v.description)) {
    return {
      status: 'EXCLUDED',
      reason: 'This looks like a balance or total line, not a transaction.',
      auto: true,
    };
  }
  if (v.amountMinor === 0) {
    return {
      status: 'EXCLUDED',
      reason: 'The amount is zero, which banks often use for a balance marker.',
      auto: true,
    };
  }
  if (v.direction === null) {
    return {
      status: 'UNUSABLE',
      reason: 'It is not clear whether this is money out or money in.',
      auto: false,
    };
  }
  if (
    !Number.isInteger(v.amountMinor) ||
    v.amountMinor < 1 ||
    v.amountMinor > MAX_AMOUNT_MINOR
  ) {
    return {
      status: 'NEEDS_ATTENTION',
      reason: 'The amount is outside what this app can record.',
      auto: false,
    };
  }
  if (!isCalendarDate(v.date)) {
    return {
      status: 'UNUSABLE',
      reason: 'This is not a real calendar date.',
      auto: false,
    };
  }
  if (v.date < MIN_TXN_DATE) {
    return {
      status: 'NEEDS_ATTENTION',
      reason:
        'This date is before 1 January 2000, which is outside the range this app records.',
      auto: false,
    };
  }
  if (v.date > todayInIST()) {
    return {
      status: 'NEEDS_ATTENTION',
      reason:
        'This date is in the future. Entries are recorded once they have happened.',
      auto: false,
    };
  }
  if ((v.description ?? '').length > MAX_DESCRIPTION) {
    return {
      status: 'NEEDS_ATTENTION',
      reason: `The description is longer than ${MAX_DESCRIPTION} characters, which is the most an entry can hold.`,
      auto: false,
    };
  }
  return ready;
}

/**
 * When nearly every row is unusable for the same reason, say it once instead
 * of listing it hundreds of times.
 */
export function dominantProblem(
  reasons: (string | null)[],
  total: number,
): { reason: string; count: number } | null {
  if (total < 3) return null;
  const tally = new Map<string, number>();
  for (const r of reasons) {
    if (!r) continue;
    // Quoted values differ row to row; the pattern is the rest of the sentence.
    const key = r
      .replace(/“[^”]*”/g, '')
      .replace(/"[^"]*"/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    tally.set(key, (tally.get(key) ?? 0) + 1);
  }
  const top = [...tally.entries()].sort((a, b) => b[1] - a[1])[0];
  return top && top[1] >= total * 0.9
    ? { reason: top[0], count: top[1] }
    : null;
}
