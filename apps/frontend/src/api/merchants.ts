import { apiFetch } from './client';
import type { Direction } from './categories';

export interface MerchantSuggestion {
  merchantKey: string | null;
  categoryId: string | null;
}

/** The remembered category for typed text (Story 12.1). Only ever a suggestion. */
export function merchantSuggestion(text: string, direction: Direction) {
  const params = new URLSearchParams({ text, direction });
  return apiFetch<MerchantSuggestion>(`/merchants/suggestion?${params.toString()}`);
}

/** The person's yes to "use this category for this merchant from now on". */
export function rememberMerchant(merchantKey: string, direction: Direction, categoryId: string) {
  return apiFetch<{ merchantKey: string; direction: Direction; categoryId: string }>('/merchants/memory', {
    method: 'PUT',
    body: JSON.stringify({ merchantKey, direction, categoryId }),
  });
}
