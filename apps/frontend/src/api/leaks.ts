import { apiFetch } from './client';

interface LeakEntryView {
  id: string;
  date: string;
  amountMinor: number;
  note: string | null;
}

export type MoneyLeak =
  | {
      key: string;
      kind: 'bank_charges';
      totalMinor: number;
      count: number;
      from: string;
      to: string;
      entryIds: string[];
      entries: LeakEntryView[];
    }
  | {
      key: string;
      kind: 'possible_double_charge';
      amountMinor: number;
      merchantKey: string;
      entryIds: [string, string];
      dates: [string, string];
      entries: LeakEntryView[];
    };

/** Story 12.4: lines only when present, each with the entries behind it. */
export function getMoneyLeaks() {
  return apiFetch<{ items: MoneyLeak[] }>('/money-leaks');
}

export function hideMoneyLeak(key: string) {
  return apiFetch<void>('/money-leaks/hidden', { method: 'POST', body: JSON.stringify({ key }) });
}
