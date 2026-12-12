/**
 * Goal arithmetic (Epic 8). Pure functions over integers in paise, with no
 * database and no floating point, so every rule is testable and nothing is
 * rounded by accident. Rounding, where it happens, is explicit and goes
 * through divideRounded.
 *
 * Nothing here judges. A projection is a statement of what the recent past
 * implies, with the basis it was built on; it is never a target, a warning
 * or a forecast.
 */
import { divideRounded } from '../common/money';

/** How many completed months a projection draws on. */
export const BASIS_MONTHS = 3;
/** Beyond this many months a date is not stated: it would mean nothing. */
export const DISTANT_MONTHS = 600;
/** The "per thousand rupees" step used by the spending connection, in paise. */
export const THOUSAND_RUPEES_MINOR = 100_000;
/** A category averaging less than this a month is too small to be worth showing. */
export const TRIVIAL_CATEGORY_MINOR = 50_000;
/** Categories shown in the connection, at most. */
export const MAX_CONNECTION_CATEGORIES = 3;
/**
 * Default categories that are not a matter of everyday choice for most
 * people. They are left out of the redirection arithmetic without being
 * labelled in any way.
 */
export const FIXED_CATEGORY_KEYS: readonly string[] = [
  'rent',
  'loans_emis',
  'insurance',
];

export interface BasisMonth {
  /** YYYY-MM */
  month: string;
  incomeMinor: number;
  expenseMinor: number;
  surplusMinor: number;
  incomeCount: number;
  expenseCount: number;
}

export type IncompleteReason =
  | 'NO_INCOME_IN_MONTH'
  | 'NO_SPENDING_IN_MONTH'
  | 'HISTORY_STARTS_MID_MONTH'
  /** From the dashboard completeness signal (Story 6.5): spending is far below stated income. */
  | 'SPENDING_LOW_AGAINST_INCOME'
  /** From the dashboard completeness signal (Story 6.5): a long stretch with no entries. */
  | 'LOGGING_GAP';

export interface Basis {
  /** Chronological, oldest first. Only months with history behind them. */
  months: BasisMonth[];
  monthsAvailable: number;
  monthsRequired: number;
  /** The middle value of the months' surplus; null until there is enough history. */
  typicalMinor: number | null;
  mayBeIncomplete: boolean;
  incompleteReasons: IncompleteReason[];
}

export interface Progress {
  declaredMinor: number;
  /** Logged income minus logged spending since the goal began; may be negative. */
  observedSurplusMinor: number;
  /** Declared plus any positive observed surplus. Never below what was declared. */
  savedMinor: number;
  remainingMinor: number;
  /** Whole percent, rounded down so 100 means reached and nothing else does. */
  percentComplete: number;
  reached: boolean;
  /** Inclusive calendar dates the observed surplus was counted over. */
  observedFrom: string;
  observedTo: string;
}

export type Projection =
  | { kind: 'REACHED' }
  | {
      kind: 'INSUFFICIENT_HISTORY';
      monthsAvailable: number;
      monthsRequired: number;
    }
  | { kind: 'NO_SURPLUS'; typicalMinor: number }
  | {
      kind: 'PROJECTED';
      typicalMinor: number;
      monthsNeeded: number;
      /** YYYY-MM, or null when it is too far away to state. */
      projectedMonth: string | null;
      distant: boolean;
      volatile: boolean;
      /** Fastest and slowest of the recent months; slowest is null if a month had nothing left. */
      range: { fastestMonths: number; slowestMonths: number | null };
    };

export type TargetComparison =
  'PROJECTED_BEFORE' | 'PROJECTED_SAME_MONTH' | 'PROJECTED_AFTER';

export interface ConnectionCategory {
  categoryId: string;
  name: string;
  averageMonthlyMinor: number;
}

export interface Connection {
  monthsUsed: number;
  typicalMinor: number;
  /** How much the timeline moves, in tenths of a month, per thousand rupees a month. */
  perThousandShiftTenths: number;
  categories: ConnectionCategory[];
}

export interface CategorySpend {
  categoryId: string | null;
  name: string;
  defaultKey: string | null;
  totalMinor: number;
}

/** Ceiling division for a non-negative numerator and a positive denominator. */
export function ceilDiv(numerator: number, denominator: number): number {
  if (denominator <= 0 || numerator < 0) {
    throw new RangeError(
      'ceilDiv needs a non-negative numerator and a positive denominator.',
    );
  }
  const quotient = Math.floor(numerator / denominator);
  return numerator % denominator === 0 ? quotient : quotient + 1;
}

/** The middle value of an odd-length list; the lower middle for an even one. */
export function median(values: number[]): number {
  if (values.length === 0) throw new RangeError('median of nothing');
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

/** YYYY-MM of the month that is `n` months after the month containing `date`. */
export function addMonths(date: string, n: number): string {
  const year = Number(date.slice(0, 4));
  const monthIndex = Number(date.slice(5, 7)) - 1 + n;
  const y = year + Math.floor(monthIndex / 12);
  const m = ((monthIndex % 12) + 12) % 12;
  return `${String(y).padStart(4, '0')}-${String(m + 1).padStart(2, '0')}`;
}

/**
 * What the Story 6.5 completeness signal found across the months a goal is
 * estimated from. Only a raised signal counts: "no signal" is not a claim
 * that the data is complete, so it adds nothing here either way.
 */
export function completenessSignals(
  states: { status: string; reasons: { code: string }[] }[],
): IncompleteReason[] {
  const out = new Set<IncompleteReason>();
  for (const state of states) {
    if (state.status !== 'may_be_incomplete') continue;
    for (const r of state.reasons) {
      if (r.code === 'spending_low_against_income') {
        out.add('SPENDING_LOW_AGAINST_INCOME');
      }
      if (r.code === 'logging_gap') out.add('LOGGING_GAP');
    }
  }
  return [...out];
}

export function buildBasis(
  months: BasisMonth[],
  earliestDate: string | null,
  signals: IncompleteReason[] = [],
): Basis {
  const reasons = new Set<IncompleteReason>(signals);
  for (const m of months) {
    if (m.incomeCount === 0) reasons.add('NO_INCOME_IN_MONTH');
    if (m.expenseCount === 0) reasons.add('NO_SPENDING_IN_MONTH');
  }
  if (
    earliestDate &&
    months.length > 0 &&
    earliestDate.slice(0, 7) === months[0].month &&
    earliestDate.slice(8, 10) !== '01'
  ) {
    reasons.add('HISTORY_STARTS_MID_MONTH');
  }
  const enough = months.length >= BASIS_MONTHS;
  return {
    months,
    monthsAvailable: months.length,
    monthsRequired: BASIS_MONTHS,
    typicalMinor: enough ? median(months.map((m) => m.surplusMinor)) : null,
    mayBeIncomplete: reasons.size > 0,
    incompleteReasons: [...reasons],
  };
}

export function buildProgress(input: {
  targetMinor: number;
  declaredMinor: number;
  observedSurplusMinor: number;
  observedFrom: string;
  observedTo: string;
}): Progress {
  const { targetMinor, declaredMinor, observedSurplusMinor } = input;
  const savedMinor = declaredMinor + Math.max(0, observedSurplusMinor);
  const remainingMinor = Math.max(0, targetMinor - savedMinor);
  const counted = BigInt(Math.min(savedMinor, targetMinor));
  const percentComplete = Number((counted * 100n) / BigInt(targetMinor));
  return {
    declaredMinor,
    observedSurplusMinor,
    savedMinor,
    remainingMinor,
    percentComplete,
    reached: savedMinor >= targetMinor,
    observedFrom: input.observedFrom,
    observedTo: input.observedTo,
  };
}

/** Months to cover `remaining` at `perMonth`, as a projection outcome. */
function monthsAt(remaining: number, perMonth: number, today: string) {
  const monthsNeeded = ceilDiv(remaining, perMonth);
  const distant = monthsNeeded > DISTANT_MONTHS;
  return {
    monthsNeeded,
    distant,
    projectedMonth: distant ? null : addMonths(today, monthsNeeded),
  };
}

export function buildProjection(input: {
  remainingMinor: number;
  basis: Basis;
  today: string;
}): Projection {
  const { remainingMinor, basis, today } = input;
  if (remainingMinor <= 0) return { kind: 'REACHED' };
  if (basis.typicalMinor === null) {
    return {
      kind: 'INSUFFICIENT_HISTORY',
      monthsAvailable: basis.monthsAvailable,
      monthsRequired: basis.monthsRequired,
    };
  }
  const typical = basis.typicalMinor;
  if (typical <= 0) return { kind: 'NO_SURPLUS', typicalMinor: typical };

  const surpluses = basis.months.map((m) => m.surplusMinor);
  const best = Math.max(...surpluses);
  const worst = Math.min(...surpluses);
  // Volatile when a recent month had nothing left, or the months differ by
  // more than half of the typical month.
  const volatile = worst <= 0 || (best - worst) * 2 > typical;

  return {
    kind: 'PROJECTED',
    typicalMinor: typical,
    ...monthsAt(remainingMinor, typical, today),
    volatile,
    range: {
      fastestMonths: ceilDiv(remainingMinor, best),
      slowestMonths: worst > 0 ? ceilDiv(remainingMinor, worst) : null,
    },
  };
}

/**
 * How a stated target date sits beside the projection. Information only:
 * which side of the date the projection falls on is never a warning.
 */
export function compareToTarget(
  projection: Projection,
  targetDate: string | null,
): TargetComparison | null {
  if (!targetDate || projection.kind !== 'PROJECTED') return null;
  if (projection.projectedMonth === null) return 'PROJECTED_AFTER';
  const target = targetDate.slice(0, 7);
  if (projection.projectedMonth < target) return 'PROJECTED_BEFORE';
  if (projection.projectedMonth === target) return 'PROJECTED_SAME_MONTH';
  return 'PROJECTED_AFTER';
}

export type Exploration =
  | { kind: 'REACHED' }
  | { kind: 'INSUFFICIENT_HISTORY' }
  | { kind: 'NO_SURPLUS_AT_AMOUNT'; adjustedMinor: number }
  | {
      kind: 'PROJECTED';
      adjustedMinor: number;
      monthsNeeded: number;
      projectedMonth: string | null;
      distant: boolean;
    };

/**
 * "If this much more (or less) were left each month": the same arithmetic
 * with the typical monthly surplus moved by a stated amount. Nothing is
 * suggested; the person chooses the amount.
 */
export function explore(input: {
  remainingMinor: number;
  typicalMinor: number | null;
  changeMinor: number;
  today: string;
}): Exploration {
  if (input.remainingMinor <= 0) return { kind: 'REACHED' };
  if (input.typicalMinor === null) return { kind: 'INSUFFICIENT_HISTORY' };
  const adjustedMinor = input.typicalMinor + input.changeMinor;
  if (adjustedMinor <= 0) {
    return { kind: 'NO_SURPLUS_AT_AMOUNT', adjustedMinor };
  }
  return {
    kind: 'PROJECTED',
    adjustedMinor,
    ...monthsAt(input.remainingMinor, adjustedMinor, input.today),
  };
}

/**
 * Relates everyday category spending to the timeline as plain arithmetic, or
 * returns null when there is nothing worth stating (Story 8.3): no timeline
 * to relate to, no category large enough, or a category that is not a matter
 * of everyday choice. Absence is the correct output in those cases, never
 * filler.
 */
export function buildConnection(input: {
  projection: Projection;
  remainingMinor: number;
  basis: Basis;
  spend: CategorySpend[];
}): Connection | null {
  const { projection, remainingMinor, basis, spend } = input;
  if (projection.kind !== 'PROJECTED' || basis.typicalMinor === null)
    return null;

  const months = basis.months.length;
  const totalAverage = divideRounded(
    spend.reduce((sum, s) => sum + s.totalMinor, 0),
    months,
  );

  const categories = spend
    .filter(
      (s) =>
        s.categoryId !== null &&
        !(s.defaultKey && FIXED_CATEGORY_KEYS.includes(s.defaultKey)),
    )
    .map((s) => ({
      categoryId: s.categoryId as string,
      name: s.name,
      averageMonthlyMinor: divideRounded(s.totalMinor, months),
    }))
    .filter(
      (c) =>
        c.averageMonthlyMinor >= TRIVIAL_CATEGORY_MINOR &&
        c.averageMonthlyMinor * 10 >= totalAverage,
    )
    .sort(
      (a, b) =>
        b.averageMonthlyMinor - a.averageMonthlyMinor ||
        a.name.localeCompare(b.name),
    )
    .slice(0, MAX_CONNECTION_CATEGORIES);

  if (categories.length === 0) return null;

  const typical = basis.typicalMinor;
  const now = divideRounded(remainingMinor * 10, typical);
  const faster = divideRounded(
    remainingMinor * 10,
    typical + THOUSAND_RUPEES_MINOR,
  );
  const perThousandShiftTenths = now - faster;
  // A shift under a tenth of a month is not worth stating.
  if (perThousandShiftTenths < 1) return null;

  return {
    monthsUsed: months,
    typicalMinor: typical,
    perThousandShiftTenths,
    categories,
  };
}
