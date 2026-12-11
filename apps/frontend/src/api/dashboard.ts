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

export interface Dashboard {
  period: DashboardPeriod;
  range: DashboardRange;
  /** null means nothing has ever been recorded. */
  earliestDate: string | null;
  totals: { incomeMinor: number; expenseMinor: number; surplusMinor: number; count: number };
  breakdown: { expense: BreakdownEntry[]; income: BreakdownEntry[] };
}

export function getDashboard(period: DashboardPeriod, anchor?: string) {
  const params = new URLSearchParams({ period });
  if (anchor) params.set('anchor', anchor);
  return apiFetch<Dashboard>(`/dashboard?${params.toString()}`);
}
