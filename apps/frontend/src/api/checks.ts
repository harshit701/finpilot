import { apiFetch } from './client';

export interface CheckQuestion {
  questionKey: string;
  lessonKey: string;
  version: number;
  text: string;
  options: { id: string; text: string }[];
}

export interface CheckResult {
  correct: boolean;
  answer: { id: string; text: string };
  nextDueOn: string;
}

/** Story 12.8: first-time questions after a lesson the person has read. */
export function checksForLesson(contentKey: string) {
  return apiFetch<{ questions: CheckQuestion[] }>(`/checks/lessons/${encodeURIComponent(contentKey)}`);
}

export function dueChecks() {
  return apiFetch<{ questions: CheckQuestion[] }>('/checks/due');
}

export function answerCheck(questionKey: string, choice: string) {
  return apiFetch<CheckResult>('/checks/answers', { method: 'POST', body: JSON.stringify({ questionKey, choice }) });
}
