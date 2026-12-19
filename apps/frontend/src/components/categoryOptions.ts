import type { Category, CategoryType, Direction } from '../api/categories';
import type { SelectOption } from './Select';

/** Group headings, in the order the kinds are listed (Story 10.1). */
const GROUP: Record<CategoryType, string> = {
  EXPENSE: 'Spending',
  INCOME: 'Income',
  INVESTING: 'Investing',
  TRANSFER: 'Transfers',
};

/** Which kinds of category can hold an entry of each direction. */
const KINDS_FOR: Record<Direction, CategoryType[]> = {
  EXPENSE: ['EXPENSE', 'INVESTING', 'TRANSFER'],
  INCOME: ['INCOME', 'INVESTING', 'TRANSFER'],
};

function grouped(categories: Category[], kinds: CategoryType[]): SelectOption[] {
  return kinds.flatMap((kind) =>
    categories.filter((c) => c.type === kind).map((c) => ({ value: c.id, label: c.name, group: GROUP[kind] })),
  );
}

/**
 * Categories the edit dialog offers for an entry (QA D4). They follow the
 * category's kind, not only the direction: an investing entry is money out
 * but belongs in an investing category, so filtering by direction alone hid
 * its own category and showed it as uncategorised.
 */
export function editCategoryOptions(direction: Direction, categories: Category[]): SelectOption[] {
  return [{ value: '', label: 'Uncategorised' }, ...grouped(categories, KINDS_FOR[direction])];
}

/** The entry's current category if the dialog can offer it, otherwise uncategorised. */
export function initialEditCategory(
  txn: { direction: Direction; categoryId: string | null },
  categories: Category[],
): string {
  if (!txn.categoryId) return '';
  const offered = editCategoryOptions(txn.direction, categories);
  return offered.some((o) => o.value === txn.categoryId) ? txn.categoryId : '';
}

/** Every category, by kind, for the History category filter (QA D8). */
export function filterCategoryOptions(categories: Category[]): SelectOption[] {
  return grouped(categories, ['EXPENSE', 'INCOME', 'INVESTING', 'TRANSFER']);
}
