import type { CategoryType } from '../generated/prisma/client';

export interface DefaultCategory {
  key: string;
  name: string;
  type: CategoryType;
  icon: string;
}

/**
 * The starting set: 16 spending, 3 income, 1 investing and 1 transfer
 * category. Names describe, they never evaluate (scope principle 2).
 */
export const DEFAULT_CATEGORIES: readonly DefaultCategory[] = [
  { key: 'food_dining', name: 'Food & dining', type: 'EXPENSE', icon: '🍽️' },
  { key: 'groceries', name: 'Groceries', type: 'EXPENSE', icon: '🛒' },
  { key: 'transport', name: 'Transport', type: 'EXPENSE', icon: '🚌' },
  { key: 'rent', name: 'Rent', type: 'EXPENSE', icon: '🏠' },
  {
    key: 'bills_utilities',
    name: 'Bills & utilities',
    type: 'EXPENSE',
    icon: '💡',
  },
  { key: 'shopping', name: 'Shopping', type: 'EXPENSE', icon: '🛍️' },
  { key: 'health', name: 'Health', type: 'EXPENSE', icon: '🩺' },
  { key: 'education', name: 'Education', type: 'EXPENSE', icon: '📚' },
  { key: 'entertainment', name: 'Entertainment', type: 'EXPENSE', icon: '🎬' },
  { key: 'travel', name: 'Travel', type: 'EXPENSE', icon: '✈️' },
  { key: 'insurance', name: 'Insurance', type: 'EXPENSE', icon: '🛡️' },
  { key: 'loans_emis', name: 'Loans & EMIs', type: 'EXPENSE', icon: '🏦' },
  {
    key: 'subscriptions',
    name: 'Subscriptions',
    type: 'EXPENSE',
    icon: '🔁',
  },
  {
    key: 'personal_care',
    name: 'Personal care',
    type: 'EXPENSE',
    icon: '🧴',
  },
  {
    key: 'gifts_donations',
    name: 'Gifts & donations',
    type: 'EXPENSE',
    icon: '🎁',
  },
  { key: 'other_expense', name: 'Other', type: 'EXPENSE', icon: '🏷️' },
  { key: 'salary', name: 'Salary', type: 'INCOME', icon: '💼' },
  { key: 'business', name: 'Business', type: 'INCOME', icon: '🧾' },
  { key: 'other_income', name: 'Other income', type: 'INCOME', icon: '➕' },
  { key: 'investments', name: 'Investments', type: 'INVESTING', icon: '📈' },
  { key: 'transfers', name: 'Transfers', type: 'TRANSFER', icon: '🔀' },
];

/** Normalised form used for per-user, per-type uniqueness. */
export function categoryNameKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Prisma nested-create payload provisioning every default for a user. */
export function defaultCategoryRows() {
  return DEFAULT_CATEGORIES.map((c) => ({
    name: c.name,
    nameKey: categoryNameKey(c.name),
    type: c.type,
    icon: c.icon,
    defaultKey: c.key,
  }));
}
