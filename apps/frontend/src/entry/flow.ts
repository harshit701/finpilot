import type { CategoryType, Direction } from '../api/categories';

/**
 * Which way the money goes once the person picks another kind of entry.
 *
 * Spending is always money out and income always money in. Investing and
 * transfers can go either way, so they start on money out, the usual case
 * (a SIP, a card bill), and only keep the last choice when the person is
 * moving between those two kinds, where they picked it themselves. Carrying
 * "money in" over from an income entry made a SIP easy to save the wrong
 * way round (live test, 20 Dec 2026).
 */
export function directionForKind(prev: CategoryType, next: CategoryType, current: Direction): Direction {
  if (next === 'EXPENSE') return 'EXPENSE';
  if (next === 'INCOME') return 'INCOME';
  const prevHasFlow = prev === 'INVESTING' || prev === 'TRANSFER';
  return prevHasFlow ? current : 'EXPENSE';
}
