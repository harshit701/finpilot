import type { CatalogEntry } from '../content/catalog';

/**
 * Story 12.8: up to two multiple-choice questions per lesson. The question
 * wording is a content-store row (group "check"), seeded, versioned and
 * tone-reviewed like any Learn page; only a reviewed row is asked. Options
 * and which one is right live here, in code. A figure-based question's right
 * answer is computed by code from the dashboard's own totals.
 */
export type OptionRole = string;

export interface CheckDefinition {
  key: string;
  lessonKey: string;
  /** Options in display order; `figure` options are filled by code. */
  options: {
    id: OptionRole;
    text?: string;
    figure?: 'difference' | 'sum' | 'spent';
  }[];
  correct: OptionRole;
  /** Needs last month's money in and money spent, both above zero. */
  usesFigures?: boolean;
}

export const CHECK_CATALOG: CatalogEntry[] = [
  {
    key: 'check.surplus.figures',
    version: 1,
    title: 'Money in and money spent',
    group: 'check',
    sortOrder: 10,
    template: `In {{refMonth}}, {{refIncome:money}} came in and {{refExpense:money}} went out. What was the difference between them?`,
  },
  {
    key: 'check.surplus.what_counts',
    version: 1,
    title: 'What moves the difference',
    group: 'check',
    sortOrder: 20,
    template: `Which of these changes the difference between money in and money spent?`,
  },
  {
    key: 'check.investing.how_counted',
    version: 1,
    title: 'How investing is counted',
    group: 'check',
    sortOrder: 30,
    template: `How does FinPilot count money put into investing?`,
  },
  {
    key: 'check.transfers.how_counted',
    version: 1,
    title: 'How a transfer is counted',
    group: 'check',
    sortOrder: 40,
    template: `Money moved from one of your own accounts to another is counted as:`,
  },
  {
    key: 'check.health_cover.sum_insured',
    version: 1,
    title: 'Sum insured',
    group: 'check',
    sortOrder: 50,
    template: `On a health insurance policy, what is the sum insured?`,
  },
];

export const CHECKS: readonly CheckDefinition[] = [
  {
    key: 'check.surplus.figures',
    lessonKey: 'concept.surplus',
    usesFigures: true,
    options: [
      { id: 'sum', figure: 'sum' },
      { id: 'difference', figure: 'difference' },
      { id: 'spent', figure: 'spent' },
    ],
    correct: 'difference',
  },
  {
    key: 'check.surplus.what_counts',
    lessonKey: 'concept.surplus',
    options: [
      { id: 'transfer', text: 'Money moved between your own accounts' },
      { id: 'food', text: 'Money spent on food' },
      { id: 'investing', text: 'Money put into investing' },
    ],
    correct: 'food',
  },
  {
    key: 'check.investing.how_counted',
    lessonKey: 'concept.investing',
    options: [
      { id: 'spending', text: 'As money spent' },
      { id: 'own', text: 'On its own, outside money spent' },
      { id: 'income', text: 'As money in' },
    ],
    correct: 'own',
  },
  {
    key: 'check.transfers.how_counted',
    lessonKey: 'concept.transfers',
    options: [
      { id: 'spent', text: 'Money spent' },
      { id: 'in', text: 'Money in' },
      { id: 'neither', text: 'Neither: it stays your money' },
    ],
    correct: 'neither',
  },
  {
    key: 'check.health_cover.sum_insured',
    lessonKey: 'essential.health_cover',
    options: [
      { id: 'premium', text: 'What the policy costs each year' },
      { id: 'limit', text: 'The most the policy pays' },
      { id: 'bill', text: 'The size of a hospital bill' },
    ],
    correct: 'limit',
  },
];

export const CHECK_BY_KEY = new Map(CHECKS.map((c) => [c.key, c]));
