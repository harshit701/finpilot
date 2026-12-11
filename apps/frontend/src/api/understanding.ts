import { apiFetch } from './client';
import type { DashboardPeriod } from './dashboard';

export type Prominence = 'normal' | 'reduced' | 'hidden';

export interface Observation {
  /** What a dismissal is recorded against. */
  key: string;
  rule: string;
  contentKey: string;
  /** The wording version shown. */
  version: number;
  text: string;
  /** What the observation is based on, in words. */
  basedOn: string;
  /** Set only when the underlying data is known to be incomplete. */
  dataNote: string | null;
  /** The entries a person can open to check it. */
  evidence: {
    from: string;
    to: string;
    direction?: 'expense' | 'income';
    categoryId?: string;
  };
  explain: { contentKey: string; title: string; prominence: Prominence } | null;
}

export function getObservations(period: DashboardPeriod, anchor?: string) {
  const params = new URLSearchParams({ period });
  if (anchor) params.set('anchor', anchor);
  return apiFetch<{ items: Observation[] }>(`/observations?${params.toString()}`);
}

export function dismissObservation(observationKey: string) {
  return apiFetch<void>('/observations/dismissals', {
    method: 'POST',
    body: JSON.stringify({ observationKey }),
  });
}

export type ReadState = 'new' | 'updated' | 'seen';

export interface EducationItem {
  contentKey: string;
  title: string;
  summary: string | null;
  group: 'essentials' | 'concepts';
  version: number;
  state: ReadState;
}

export interface EducationArticle {
  contentKey: string;
  version: number;
  title: string;
  summary: string | null;
  group: string;
  paragraphs: string[];
}

export function listEducation() {
  return apiFetch<{ items: EducationItem[] }>('/education');
}

/** Deliberate retrieval: always answers, and records that it was read. */
export function getEducation(contentKey: string) {
  return apiFetch<EducationArticle>(`/education/${encodeURIComponent(contentKey)}`);
}

export function stopSuggesting(contentKey: string) {
  return apiFetch<void>(`/education/${encodeURIComponent(contentKey)}/dismiss`, { method: 'POST' });
}
