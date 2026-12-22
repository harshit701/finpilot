import { apiFetch } from './client';
import type { CategoryType, Direction } from './categories';

export interface Transaction {
  id: string;
  amountMinor: number;
  direction: Direction;
  /** YYYY-MM-DD, a calendar date rather than a timestamp. */
  date: string;
  categoryId: string | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
  /** Story 12.1, present only while merchant memory is on. */
  merchantKey?: string | null;
  categorySource?: 'USER' | 'MEMORY' | 'AI' | null;
  /** Story 12.3, present only while the decoder is on. */
  hasStatementCode?: boolean;
  /** Story 12.1: an edit gave this merchant a category other than the remembered one. */
  memoryPrompt?: { merchantKey: string; rememberedCategoryId: string; newCategoryId: string };
}

export type TransactionSort = 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';

/** What entries count as, which follows the category's kind (Story 10.2). */
export type TransactionKind = 'spending' | 'income' | 'investing' | 'transfer';

export interface TransactionFilter {
  /** Inclusive YYYY-MM-DD bounds. */
  from?: string;
  to?: string;
  direction?: Direction;
  kind?: TransactionKind;
  categoryId?: string;
  uncategorised?: boolean;
  minAmountMinor?: number;
  maxAmountMinor?: number;
  q?: string;
  sort?: TransactionSort;
}

export interface TransactionPage {
  items: Transaction[];
  page: number;
  pageSize: number;
  total: number;
  /** Totals for the whole filtered set, not just this page. */
  sum: { incomeMinor: number; expenseMinor: number; investedNetMinor: number };
}

export interface TransactionPatch {
  amountMinor?: number;
  date?: string;
  /** null means uncategorised. */
  categoryId?: string | null;
  note?: string | null;
}

export interface NewTransaction {
  amountMinor: number;
  direction: Direction;
  date?: string;
  categoryId?: string | null;
  note?: string | null;
  /** Same key on a retry returns the original entry instead of a second one. */
  clientRequestId: string;
  /** Story 12.1: MEMORY when the person confirmed a remembered category. */
  categorySource?: 'USER' | 'MEMORY';
}

export interface SuggestedCategory {
  id: string;
  name: string;
  type: CategoryType;
  icon: string | null;
  colour: string | null;
}

export function createTransaction(input: NewTransaction) {
  return apiFetch<Transaction>('/transactions', { method: 'POST', body: JSON.stringify(input) });
}

export function listTransactions(filter: TransactionFilter = {}, page = 1, pageSize = 30) {
  const params = new URLSearchParams();
  if (filter.from) params.set('from', filter.from);
  if (filter.to) params.set('to', filter.to);
  if (filter.direction) params.set('direction', filter.direction);
  if (filter.kind) params.set('kind', filter.kind);
  if (filter.categoryId) params.set('categoryId', filter.categoryId);
  if (filter.uncategorised) params.set('uncategorised', 'true');
  if (filter.minAmountMinor !== undefined) params.set('minAmountMinor', String(filter.minAmountMinor));
  if (filter.maxAmountMinor !== undefined) params.set('maxAmountMinor', String(filter.maxAmountMinor));
  if (filter.q) params.set('q', filter.q);
  if (filter.sort) params.set('sort', filter.sort);
  params.set('page', String(page));
  params.set('pageSize', String(pageSize));
  return apiFetch<TransactionPage>(`/transactions?${params.toString()}`);
}

export function updateTransaction(id: string, patch: TransactionPatch) {
  return apiFetch<Transaction>(`/transactions/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function deleteTransaction(id: string) {
  return apiFetch<{ deleted: true; id: string; undoUntil: string }>(
    `/transactions/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

export function restoreTransaction(id: string) {
  return apiFetch<Transaction>(`/transactions/${encodeURIComponent(id)}/restore`, { method: 'POST' });
}

export function suggestedCategories(direction: Direction) {
  return apiFetch<{ items: SuggestedCategory[] }>(`/transactions/suggestions?direction=${direction}`);
}
