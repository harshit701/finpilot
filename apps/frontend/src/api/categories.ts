import { apiFetch } from './client';

/** Which way money moved on an entry. */
export type Direction = 'EXPENSE' | 'INCOME';

/** What a category is for. Investing and transfer take money either way. */
export type CategoryType = Direction | 'INVESTING' | 'TRANSFER';

export interface Category {
  id: string;
  name: string;
  type: CategoryType;
  icon: string | null;
  colour: string | null;
  isDefault: boolean;
  transactionCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryList {
  items: Category[];
  uncategorisedCount: number;
}

export interface NewCategory {
  name: string;
  type: CategoryType;
  icon?: string;
  colour?: string;
}

export interface CategoryUpdate {
  name?: string;
  icon?: string;
  colour?: string;
}

export type DeleteOption = { reassignTo: string } | { uncategorise: true };

export function listCategories() {
  return apiFetch<CategoryList>('/categories');
}

export function createCategory(input: NewCategory) {
  return apiFetch<Category>('/categories', { method: 'POST', body: JSON.stringify(input) });
}

export function updateCategory(id: string, input: CategoryUpdate) {
  return apiFetch<Category>(`/categories/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteCategory(id: string, option?: DeleteOption) {
  const query = option
    ? 'reassignTo' in option
      ? `?reassignTo=${encodeURIComponent(option.reassignTo)}`
      : '?uncategorise=true'
    : '';
  return apiFetch<{ deleted: true; transactionsReassigned: number }>(
    `/categories/${encodeURIComponent(id)}${query}`,
    { method: 'DELETE' },
  );
}

export function restoreDefaultCategories() {
  return apiFetch<{ restored: number }>('/categories/restore-defaults', { method: 'POST' });
}
