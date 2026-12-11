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

export interface Dashboard {
  period: DashboardPeriod;
  range: DashboardRange;
  /** null means nothing has ever been recorded. */
  earliestDate: string | null;
  totals: { incomeMinor: number; expenseMinor: number; surplusMinor: number; count: number };
  breakdown: { expense: BreakdownEntry[]; income: BreakdownEntry[] };
  comparison: Comparison;
}

export function getDashboard(period: DashboardPeriod, anchor?: string) {
  const params = new URLSearchParams({ period });
  if (anchor) params.set('anchor', anchor);
  return apiFetch<Dashboard>(`/dashboard?${params.toString()}`);
}
