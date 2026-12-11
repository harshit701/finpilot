import type { Period } from '../../common/calendar';
import type { TemplateVars } from '../content/template';
import type { AggregateReader } from './aggregates';

export interface DateWindow {
  from: string;
  to: string;
}

export interface CategoryInfo {
  name: string;
  defaultKey: string | null;
}

/** Everything a rule may look at. Rules read only through this, always for one user. */
export interface RuleContext {
  userId: string;
  period: Period;
  today: string;
  /** The period being looked at, cut off at today when still in progress. */
  current: DateWindow & { days: number; inProgress: boolean };
  /** The full calendar period containing `current`. */
  full: DateWindow & { days: number };
  /** The nth earlier period (1 = the one before), cut to the same elapsed days when in progress. */
  previous: (n: number) => DateWindow;
  /** The nth earlier period in full (1 = the one before), never cut short. */
  earlier: (n: number) => DateWindow;
  agg: AggregateReader;
  /** The earliest live transaction date this person has, if any. */
  earliest: string | null;
  profile: {
    monthlyIncomeMinor: number | null;
    incomeRegularity: 'REGULAR' | 'IRREGULAR' | null;
  };
  categories: Map<string, CategoryInfo>;
}

/** What an observation says it is based on, rendered through the content store. */
export interface BasedOn {
  count: number;
  scope: string;
  from: string;
  to: string;
  /** True when the figure is set against earlier periods. */
  baseline: boolean;
  unit: Period;
}

/** The transactions a person can open to check an observation. */
export interface Evidence {
  from: string;
  to: string;
  direction?: 'expense' | 'income';
  categoryId?: string;
}

export interface Candidate {
  /** Stable per rule, subject and period; what a dismissal is recorded against. */
  key: string;
  rule: ObservationRule;
  contentKey: string;
  vars: TemplateVars;
  basedOn: BasedOn;
  evidence: Evidence;
  /** The concept an observation routes into (Story 7.2). */
  explainKey: string;
}

/** Fixed order of usefulness, used to pick the top one or two. Not a score. */
export const RULE_PRIORITY = [
  'category_shift',
  'logged_low',
  'one_off',
  'surplus_direction',
  'weekday',
] as const;

export type ObservationRule = (typeof RULE_PRIORITY)[number];

export type Rule = (ctx: RuleContext) => Promise<Candidate | null>;
