export type IncomeRegularity = 'REGULAR' | 'IRREGULAR';

export interface AuthenticatedUser {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  isEmailVerified: boolean;
  emailVerifiedAt: string | null;
  /** Integer paise; null means not stated. */
  monthlyIncomeMinor: number | null;
  incomeRegularity: IncomeRegularity | null;
  /** 0 is a stated fact; null means unknown. */
  dependants: number | null;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
}
