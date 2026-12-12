import { apiFetch } from './client';

export type DashboardPeriod = 'week' | 'month' | 'year';

export interface BreakdownEntry {
  /** null means Uncategorised. */
  categoryId: string | null;
  name: string;
  colour: string | null;
  amountMinor: number;
  count: number;
  /** Whole percent; each list sums to exactly 100. */
  sharePercent: number;
}

export interface DashboardRange {
  /** Inclusive YYYY-MM-DD bounds. */
  from: string;
  to: string;
  days: number;
  isCurrent: boolean;
  inProgress: boolean;
  elapsedDays: number;
  prevAnchor: string | null;
  nextAnchor: string | null;
}

export type ComparisonState = 'changed' | 'unchanged' | 'previous_zero';

export interface Change {
  currentMinor: number;
  previousMinor: number;
  /** current minus previous, signed. */
  changeMinor: number;
  /** Whole percent against the previous figure; null when a proportion would mislead. */
  changePercent: number | null;
  state: ComparisonState;
  note: string | null;
}

export interface CategoryChange extends Omit<Change, 'state'> {
  categoryId: string | null;
  name: string;
  colour: string | null;
  state: ComparisonState;
  categoryState: 'changed' | 'unchanged' | 'new' | 'none_now';
}

export interface Comparison {
  status: 'available' | 'unavailable';
  reason: string | null;
  /** Why no comparison is shown, as a plain statement about the data. */
  message: string | null;
  current: { from: string; to: string; days: number };
  previous: { from: string; to: string; days: number; periodFrom: string; periodTo: string };
  /** The period is unfinished, so it is set beside the same stretch of the earlier one. */
  likeForLike: boolean;
  lengthDiffers: boolean;
  /** Disclosures about the comparison, in words. */
  notes: string[];
  totals?: { income: Change; expense: Change; surplus: Change };
  categories?: { expense: CategoryChange[]; income: CategoryChange[] };
}

export type CompletenessStatus = 'not_assessed' | 'no_signal' | 'may_be_incomplete';

/** Story 6.5: describes the data, never the person. */
export interface Completeness {
  status: CompletenessStatus;
  incomeBasis: 'not_declared' | 'declared_regular' | 'declared_irregular';
  message: { title: string; lines: string[]; explain: string } | null;
  /** Hidden by the person for this period; the state itself stays readable. */
  dismissed: boolean;
  periodKey: string;
}

export interface Dashboard {
  period: DashboardPeriod;
  range: DashboardRange;
  /** null means nothing has ever been recorded. */
  earliestDate: string | null;
  totals: {
    incomeMinor: number;
    expenseMinor: number;
    surplusMinor: number;
    /** Put into investing less taken out; negative means taken out. */
    investedNetMinor: number;
    /** Difference less what went into investing. */
    keptAsCashMinor: number;
    /** Money moved between the person's own accounts; counted in none of the figures. */
    movedBetweenAccountsMinor: number;
    /** How many investing entries the period holds. */
    investingCount: number;
    count: number;
  };
  breakdown: { expense: BreakdownEntry[]; income: BreakdownEntry[] };
  comparison: Comparison;
  completeness: Completeness;
}

export function getDashboard(period: DashboardPeriod, anchor?: string) {
  const params = new URLSearchParams({ period });
  if (anchor) params.set('anchor', anchor);
  return apiFetch<Dashboard>(`/dashboard?${params.toString()}`);
}

/** Hides the completeness note for the period containing `anchor`. */
export function dismissCompleteness(period: DashboardPeriod, anchor?: string) {
  return apiFetch<Completeness>('/completeness/dismiss', {
    method: 'POST',
    body: JSON.stringify({ period, ...(anchor ? { anchor } : {}) }),
  });
}
