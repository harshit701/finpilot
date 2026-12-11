import { divideRounded } from '../../../common/money';
import type { Rule } from '../types';
import { FIXED_DEFAULT_KEYS, periodName } from './util';

const MIN_CURRENT_ENTRIES = 5;
const MIN_PREVIOUS_ENTRIES = 3;
/** One entry must be at least ₹5,000 ... */
const MIN_AMOUNT_MINOR = 500_000;
/** ... and at least this share of everything that went out in the period. */
const MIN_SHARE_PERCENT = 40;

/**
 * A single large entry is shaping a period, and the picture without it is
 * different (Story 7.3). It only states the arithmetic: the share, the total
 * without it, and the earlier figure. Regular fixed categories such as rent
 * are left out of consideration, since a large rent entry is not "one-off".
 */
export const oneOff: Rule = async (ctx) => {
  if (!ctx.earliest) return null;
  const previousWindow = ctx.previous(1);
  // History must cover the earlier period, or there is nothing fair to set it against.
  if (ctx.earliest > previousWindow.from) return null;

  const [current, previous] = await Promise.all([
    ctx.agg.window(ctx.current),
    ctx.agg.window(previousWindow),
  ]);
  if (current.count < MIN_CURRENT_ENTRIES) return null;
  if (previous.count < MIN_PREVIOUS_ENTRIES) return null;
  if (current.expenseMinor <= 0) return null;

  const fixedIds = [...ctx.categories]
    .filter(([, c]) => c.defaultKey && FIXED_DEFAULT_KEYS.has(c.defaultKey))
    .map(([id]) => id);
  const big = await ctx.agg.largestExpense(ctx.current, fixedIds);
  if (!big || big.amountMinor < MIN_AMOUNT_MINOR) return null;

  const share = divideRounded(big.amountMinor * 100, current.expenseMinor);
  if (share < MIN_SHARE_PERCENT) return null;

  const merchant = big.merchant?.trim();
  const label =
    merchant ||
    (big.categoryId ? ctx.categories.get(big.categoryId)?.name : undefined) ||
    null;

  return {
    key: `one_off:${big.id}:${ctx.period}:${ctx.full.from}`,
    rule: 'one_off',
    contentKey: 'observation.one_off',
    vars: {
      label,
      day: big.date,
      amount: big.amountMinor,
      share,
      without: current.expenseMinor - big.amountMinor,
      previous: previous.expenseMinor,
      inProgress: ctx.current.inProgress,
      unit: ctx.period,
      periodName: periodName(ctx.period, ctx.full.from, ctx.today),
    },
    basedOn: {
      count: current.expenseCount,
      scope: 'everything that went out',
      from: ctx.current.from,
      to: ctx.current.to,
      baseline: true,
      unit: ctx.period,
    },
    evidence: {
      from: ctx.current.from,
      to: ctx.current.to,
      direction: 'expense',
    },
    explainKey: 'concept.comparison',
  };
};
