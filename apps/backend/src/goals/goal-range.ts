/**
 * Story 12.6: goal dates as a range. The single projected month becomes the
 * span between the 20th and 80th percentile of many resampled futures, each
 * built by drawing monthly money left, with replacement, from the last six
 * completed months. Stated with its basis in words: "if the coming months
 * look like the last six". Integer paise throughout; the random draws only
 * pick which past month to repeat, and are seeded so the same history always
 * gives the same range.
 */
import { addMonths, DISTANT_MONTHS } from './goal-math';

/** Months of history a range is resampled from, at most. */
export const RANGE_MONTHS = 6;
/** Fewer months than this and no range is shown. */
export const RANGE_MIN_MONTHS = 3;
/** Starting rule from the plan: the 20th and 80th percentile dates. */
export const LOW_PERCENTILE = 20;
export const HIGH_PERCENTILE = 80;
const PATHS = 1000;

export type GoalRange =
  | { kind: 'REACHED' }
  | {
      kind: 'NOT_ENOUGH_HISTORY';
      monthsAvailable: number;
      monthsRequired: number;
    }
  /** Fewer than one in five of the resampled futures reach it within 50 years. */
  | { kind: 'NOT_WITHIN_RANGE'; monthsUsed: number }
  | {
      kind: 'RANGE';
      monthsUsed: number;
      earliestMonths: number;
      /** Null when the slower end is beyond 50 years. */
      latestMonths: number | null;
      /** YYYY-MM */
      earliestMonth: string;
      latestMonth: string | null;
      lowPercentile: number;
      highPercentile: number;
    };

/** Small deterministic generator (mulberry32), so a range never flickers. */
function generator(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedFor(remaining: number, surpluses: number[]): number {
  let h = 2166136261;
  for (const n of [remaining, ...surpluses]) {
    const s = String(n);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h ^= 44; // separator
  }
  return h >>> 0;
}

/** The value at a whole percentile of a sorted list (nearest rank). */
function percentile(sorted: number[], p: number): number {
  const rank = Math.max(1, Math.ceil((p * sorted.length) / 100));
  return sorted[rank - 1];
}

export function buildRange(input: {
  remainingMinor: number;
  /** Money left in each of the recent completed months, oldest first. */
  surpluses: number[];
  today: string;
}): GoalRange {
  const { remainingMinor, today } = input;
  const surpluses = input.surpluses.slice(-RANGE_MONTHS);
  if (remainingMinor <= 0) return { kind: 'REACHED' };
  if (surpluses.length < RANGE_MIN_MONTHS) {
    return {
      kind: 'NOT_ENOUGH_HISTORY',
      monthsAvailable: surpluses.length,
      monthsRequired: RANGE_MIN_MONTHS,
    };
  }

  const NEVER = DISTANT_MONTHS + 1;
  const next = generator(seedFor(remainingMinor, surpluses));
  const outcomes: number[] = [];
  for (let p = 0; p < PATHS; p++) {
    let saved = 0;
    let month = 0;
    while (saved < remainingMinor && month < NEVER) {
      saved += surpluses[Math.floor(next() * surpluses.length)];
      month++;
    }
    outcomes.push(saved >= remainingMinor ? month : NEVER);
  }
  outcomes.sort((a, b) => a - b);
  const low = percentile(outcomes, LOW_PERCENTILE);
  const high = percentile(outcomes, HIGH_PERCENTILE);
  if (low >= NEVER) {
    return { kind: 'NOT_WITHIN_RANGE', monthsUsed: surpluses.length };
  }
  const latest = high >= NEVER ? null : high;
  return {
    kind: 'RANGE',
    monthsUsed: surpluses.length,
    earliestMonths: low,
    latestMonths: latest,
    earliestMonth: addMonths(today, low),
    latestMonth: latest === null ? null : addMonths(today, latest),
    lowPercentile: LOW_PERCENTILE,
    highPercentile: HIGH_PERCENTILE,
  };
}
