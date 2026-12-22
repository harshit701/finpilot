import { apiFetch } from './client';
import type { EducationArticle } from './understanding';

export interface MomentLesson extends EducationArticle {
  /** Which row of the trigger table fired. */
  trigger: string;
}

/** Story 12.7: at most one lesson per visit, chosen from the person's own data. */
export function getMomentLesson() {
  return apiFetch<{ lesson: MomentLesson | null }>('/lessons/moment');
}

/** "This helped", stored with the content key and version. */
export function markHelped(contentKey: string, contentVersion: number) {
  return apiFetch<void>('/lessons/helped', {
    method: 'POST',
    body: JSON.stringify({ contentKey, contentVersion }),
  });
}
