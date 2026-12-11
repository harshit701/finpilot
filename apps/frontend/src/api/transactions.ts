import { apiFetch } from './client';
import type { CategoryType } from './categories';

export interface Transaction {
  id: string;
  amountMinor: number;
  direction: CategoryType;
  /** YYYY-MM-DD, a calendar date rather than a timestamp. */
  date: string;
  categoryId: string | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TransactionPage {
  items: Transaction[];
  page: number;
  pageSize: number;
  total: number;
}

export interface NewTransaction {
  amountMinor: number;
  direction: CategoryType;
  date?: string;
  categoryId?: string | null;
  note?: string | null;
  /** Same key on a retry returns the original entry instead of a second one. */
  clientRequestId: string;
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

export function listTransactions(page = 1, pageSize = 30) {
  return apiFetch<TransactionPage>(`/transactions?page=${page}&pageSize=${pageSize}`);
}

export function suggestedCategories(direction: CategoryType) {
  return apiFetch<{ items: SuggestedCategory[] }>(`/transactions/suggestions?direction=${direction}`);
}
