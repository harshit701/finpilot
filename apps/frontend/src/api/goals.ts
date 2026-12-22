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
  /** Story 12.6, present only while the range is on. */
  dateRange?: GoalRange;
}

/** Story 12.6: when a goal could be reached, as a range. */
export type GoalRange =
  | { kind: 'REACHED' }
  | { kind: 'NOT_ENOUGH_HISTORY'; monthsAvailable: number; monthsRequired: number }
  | { kind: 'NOT_WITHIN_RANGE'; monthsUsed: number }
  | {
      kind: 'RANGE';
      monthsUsed: number;
      earliestMonths: number;
      latestMonths: number | null;
      earliestMonth: string;
      latestMonth: string | null;
      lowPercentile: number;
      highPercentile: number;
    };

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

/** Story 12.5: one change the person chooses. */
export type WhatIfChange = 'category' | 'income' | 'oneOff';

export interface WhatIfGoalSide {
  remainingMinor: number;
  projection: Projection;
  dateRange?: GoalRange;
}

export interface WhatIfResult {
  whatIf: true;
  change: WhatIfChange;
  amountMinor: number;
  category: { id: string; name: string; averageMonthlyMinor: number | null } | null;
  thinBase: boolean;
  basis: { months: BasisMonth[]; monthsAvailable: number; monthsRequired: number; mayBeIncomplete: boolean };
  moneyLeftPerMonth: { baseMinor: number | null; scenarioMinor: number | null };
  oneOffOutMinor: number;
  goals: { id: string; name: string; base: WhatIfGoalSide; scenario: WhatIfGoalSide }[];
}

/** A GET: a what-if is never saved. */
export function getWhatIf(change: WhatIfChange, amountMinor: number, categoryId?: string) {
  const p = new URLSearchParams({ change, amountMinor: String(amountMinor) });
  if (categoryId) p.set('categoryId', categoryId);
  return apiFetch<WhatIfResult>(`/what-if?${p.toString()}`);
}
