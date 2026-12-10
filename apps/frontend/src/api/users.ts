import { apiFetch } from './client';
import type { AuthenticatedUser, IncomeRegularity } from '../types/auth';

export interface ProfileUpdate {
  firstName?: string | null;
  lastName?: string | null;
  /** Integer paise. */
  monthlyIncomeMinor?: number | null;
  incomeRegularity?: IncomeRegularity | null;
  dependants?: number | null;
  email?: string;
  currentPassword?: string;
}

export function updateProfile(input: ProfileUpdate) {
  return apiFetch<{ user: AuthenticatedUser }>('/users/me', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}
