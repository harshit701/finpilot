import type { CategoryType } from '../generated/prisma/client';

export type Direction = 'EXPENSE' | 'INCOME';

/**
 * Which way money may move through each kind of category (Story 10.1).
 * Spending takes money out only, income takes money in only, and investing
 * and transfers take either, since money goes both ways through them.
 */
const ACCEPTS: Record<CategoryType, readonly Direction[]> = {
  EXPENSE: ['EXPENSE'],
  INCOME: ['INCOME'],
  INVESTING: ['EXPENSE', 'INCOME'],
  TRANSFER: ['EXPENSE', 'INCOME'],
};

export function categoryAcceptsDirection(
  type: CategoryType,
  direction: Direction,
): boolean {
  return ACCEPTS[type].includes(direction);
}

/** Category types an entry of this direction may be filed under. */
export function typesFor(direction: Direction): CategoryType[] {
  return (Object.keys(ACCEPTS) as CategoryType[]).filter((t) =>
    ACCEPTS[t].includes(direction),
  );
}
