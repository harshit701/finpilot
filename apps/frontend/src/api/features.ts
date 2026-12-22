import { apiFetch } from './client';

/** Epic 12 Phase A switches; every one is off unless the server turns it on. */
export interface Features {
  merchantMemory: boolean;
  statementDecoder: boolean;
  moneyLeaks: boolean;
  whatIf: boolean;
  goalRange: boolean;
  timelyLessons: boolean;
  lessonChecks: boolean;
}

export const ALL_OFF: Features = {
  merchantMemory: false,
  statementDecoder: false,
  moneyLeaks: false,
  whatIf: false,
  goalRange: false,
  timelyLessons: false,
  lessonChecks: false,
};

export function getFeatures() {
  return apiFetch<Features>('/features');
}
