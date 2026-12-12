import type { CategoryType, Prisma } from '../generated/prisma/client';

type Direction = 'EXPENSE' | 'INCOME';

/**
 * What an entry counts as (Story 10.2). It follows the category's type, not
 * only the direction, because investing and transfer categories take money
 * either way. An uncategorised entry keeps its old meaning: out is spending,
 * in is money in.
 */
export type Flow =
  | 'income'
  | 'spending'
  | 'investedOut'
  | 'investedIn'
  | 'transfer';

export function flowOf(
  direction: Direction,
  categoryType: CategoryType | null | undefined,
): Flow {
  if (categoryType === 'INVESTING') {
    return direction === 'EXPENSE' ? 'investedOut' : 'investedIn';
  }
  if (categoryType === 'TRANSFER') return 'transfer';
  return direction === 'EXPENSE' ? 'spending' : 'income';
}

export interface FlowTotals {
  incomeMinor: number;
  spendingMinor: number;
  investedOutMinor: number;
  investedInMinor: number;
  /** Both directions together, only ever shown as "not counted". */
  transferMinor: number;
  /** Money in minus money spent, unchanged by investing or transfers. */
  differenceMinor: number;
  /** Put into investing less taken out; negative means taken out. */
  investedNetMinor: number;
  /** Difference less what went into investing. */
  keptAsCashMinor: number;
}

export interface FlowRow {
  direction: Direction;
  categoryId: string | null;
  amountMinor: number;
}

/** Sums rows that are already grouped by direction and category. */
export function summariseFlows(
  rows: readonly FlowRow[],
  typeOf: (categoryId: string) => CategoryType | null | undefined,
): FlowTotals {
  const sums: Record<Flow, number> = {
    income: 0,
    spending: 0,
    investedOut: 0,
    investedIn: 0,
    transfer: 0,
  };
  for (const r of rows) {
    const type = r.categoryId ? typeOf(r.categoryId) : null;
    sums[flowOf(r.direction, type)] += r.amountMinor;
  }
  const differenceMinor = sums.income - sums.spending;
  const investedNetMinor = sums.investedOut - sums.investedIn;
  return {
    incomeMinor: sums.income,
    spendingMinor: sums.spending,
    investedOutMinor: sums.investedOut,
    investedInMinor: sums.investedIn,
    transferMinor: sums.transfer,
    differenceMinor,
    investedNetMinor,
    keptAsCashMinor: differenceMinor - investedNetMinor,
  };
}

/** Rows that count as money spent: an out entry in a spending category, or in none. */
export const spendingWhere: Prisma.TransactionWhereInput = {
  direction: 'EXPENSE',
  OR: [{ categoryId: null }, { category: { type: 'EXPENSE' } }],
};

/** Rows that count as money in: an in entry in an income category, or in none. */
export const incomeWhere: Prisma.TransactionWhereInput = {
  direction: 'INCOME',
  OR: [{ categoryId: null }, { category: { type: 'INCOME' } }],
};
