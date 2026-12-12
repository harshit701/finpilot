import { apiFetch } from './client';

export type GoalStatus = 'ACTIVE' | 'COMPLETED' | 'ABANDONED';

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
  | 'SPENDING_LOW_AGAINST_INCOME'
  | 'LOGGING_GAP';

export interface Basis {
  /** Oldest first. */
  months: BasisMonth[];
  monthsAvailable: number;
  monthsRequired: number;
  typicalMinor: number | null;
  mayBeIncomplete: boolean;
  incompleteReasons: IncompleteReason[];
}

export interface Progress {
  declaredMinor: number;
  /** Money in minus money spent since the goal began; can be negative. */
  observedSurplusMinor: number;
  savedMinor: number;
  remainingMinor: number;
  percentComplete: number;
  reached: boolean;
  observedFrom: string;
  observedTo: string;
}

export type Projection =
  | { kind: 'REACHED' }
  | { kind: 'INSUFFICIENT_HISTORY'; monthsAvailable: number; monthsRequired: number }
  | { kind: 'NO_SURPLUS'; typicalMinor: number }
  | {
      kind: 'PROJECTED';
      typicalMinor: number;
      monthsNeeded: number;
      /** YYYY-MM, or null when too far away to state. */
      projectedMonth: string | null;
      distant: boolean;
      volatile: boolean;
      range: { fastestMonths: number; slowestMonths: number | null };
    };

export type TargetComparison = 'PROJECTED_BEFORE' | 'PROJECTED_SAME_MONTH' | 'PROJECTED_AFTER';

export interface Connection {
  monthsUsed: number;
  typicalMinor: number;
  /** Tenths of a month moved per thousand rupees a month. */
  perThousandShiftTenths: number;
  categories: { categoryId: string; name: string; averageMonthlyMinor: number }[];
}

export interface Goal {
  id: string;
  name: string;
  targetAmountMinor: number;
  savedAmountMinor: number;
  targetDate: string | null;
  targetDatePassed: boolean;
  note: string | null;
  status: GoalStatus;
  progress: Progress;
  /** Null once a goal is no longer active. */
  projection: Projection | null;
  targetComparison: TargetComparison | null;
  connection: Connection | null;
}

export interface SharedSurplus {
  activeGoals: number;
  applies: boolean;
}

export interface GoalList {
  items: Goal[];
  basis: Basis;
  sharedSurplus: SharedSurplus;
}

export interface GoalInput {
  name: string;
  targetAmountMinor: number;
  savedAmountMinor?: number;
  targetDate?: string;
  note?: string | null;
}

export interface GoalPatch {
  name?: string;
  targetAmountMinor?: number;
  savedAmountMinor?: number;
  targetDate?: string | null;
  note?: string | null;
  status?: GoalStatus;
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

export interface ExploreResult {
  changeMinor: number;
  typicalMinor: number | null;
  baseline: Exploration;
  adjusted: Exploration;
  mayBeIncomplete: boolean;
}

export const listGoals = () => apiFetch<GoalList>('/goals');

export const createGoal = (input: GoalInput) =>
  apiFetch<Goal>('/goals', { method: 'POST', body: JSON.stringify(input) });

export const updateGoal = (id: string, patch: GoalPatch) =>
  apiFetch<Goal>(`/goals/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) });

export const deleteGoal = (id: string) =>
  apiFetch<{ deleted: true }>(`/goals/${encodeURIComponent(id)}`, { method: 'DELETE' });

export const exploreGoal = (id: string, changeMinor: number) =>
  apiFetch<ExploreResult>(`/goals/${encodeURIComponent(id)}/explore?changeMinor=${changeMinor}`);
