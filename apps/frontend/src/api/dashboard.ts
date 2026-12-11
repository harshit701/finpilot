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
  totals: { incomeMinor: number; expenseMinor: number; surplusMinor: number; count: number };
  breakdown: { expense: BreakdownEntry[]; income: BreakdownEntry[] };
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
