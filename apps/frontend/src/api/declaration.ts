import { apiFetch } from './client';

export type CoverAnswer = 'YES' | 'NO' | 'UNSURE';
export type DeclaredFact = 'healthCover' | 'termCover' | 'savedMinor' | 'obligations';

export interface FactView<T> {
  /** null means unanswered, which is never the same as any answer. */
  value: T | null;
  answeredAt: string | null;
  /** Older than its interval: still used, but it may have changed. */
  aged: boolean;
}

export interface Obligation {
  id: string;
  name: string;
  /** Integer paise per month. */
  amountMinor: number;
  confirmedAt: string;
  aged: boolean;
}

export interface Declaration {
  healthCover: FactView<CoverAnswer>;
  termCover: FactView<CoverAnswer>;
  /** Integer paise; 0 is a stated fact. */
  savedMinor: FactView<number>;
  obligations: {
    answered: boolean;
    answeredAt: string | null;
    totalMinor: number | null;
    aged: boolean;
    items: Obligation[];
  };
  staleness: { agedFacts: DeclaredFact[]; dismissed: boolean; showPrompt: boolean };
  offer: { dismissed: boolean; anyAnswered: boolean };
}

export interface DeclarationUpdate {
  healthCover?: CoverAnswer | null;
  termCover?: CoverAnswer | null;
  /** Integer paise. */
  savedMinor?: number | null;
  obligationsNone?: true | null;
}

const post = <T>(path: string, body?: unknown) =>
  apiFetch<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });

export const getDeclaration = () => apiFetch<Declaration>('/declaration');

export const updateDeclaration = (input: DeclarationUpdate) =>
  apiFetch<Declaration>('/declaration', { method: 'PATCH', body: JSON.stringify(input) });

export const confirmFacts = (facts: DeclaredFact[]) => post<Declaration>('/declaration/confirm', { facts });

export const dismissStaleness = () => post<Declaration>('/declaration/staleness/dismiss');

export const dismissOffer = () => post<Declaration>('/declaration/offer/dismiss');

export const addObligation = (name: string, amountMinor: number) =>
  post<Declaration>('/declaration/obligations', { name, amountMinor });

export const updateObligation = (id: string, input: { name?: string; amountMinor?: number }) =>
  apiFetch<Declaration>(`/declaration/obligations/${id}`, { method: 'PATCH', body: JSON.stringify(input) });

export const removeObligation = (id: string) =>
  apiFetch<Declaration>(`/declaration/obligations/${id}`, { method: 'DELETE' });
