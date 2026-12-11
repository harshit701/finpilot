import { addDays, toDateOnly } from '../../../common/calendar';
import { divideRounded } from '../../../common/money';
import type { Rule } from '../types';
import { FIXED_DEFAULT_KEYS } from './util';

const WINDOW_DAYS = 84; // twelve full weeks
const MIN_ENTRIES = 12;
/** The two busiest days must carry at least this share of a category's spending. */
const MIN_TWO_DAY_SHARE_PERCENT = 55;
const NAMES = [
  'Mondays',
  'Tuesdays',
  'Wednesdays',
  'Thursdays',
  'Fridays',
  'Saturdays',
  'Sundays',
];

/** Monday is 0: the week starts on Monday everywhere in FinPilot. */
const weekdayIndex = (date: string) => (toDateOnly(date).getUTCDay() + 6) % 7;

/**
 * Spending in one category lands mostly on particular days of the week
 * (Story 7.3). Looks at the last twelve weeks, needs a dozen entries in the
 * category, and states only the share and the days.
 */
export const weekday: Rule = async (ctx) => {
  if (!ctx.earliest) return null;
  const to = ctx.current.to;
  const from = addDays(to, -(WINDOW_DAYS - 1));
  // Twelve weeks of history, or the picture rests on too little.
  if (ctx.earliest > from) return null;

  const rows = await ctx.agg.expenseRows({ from, to });
  const byCategory = new Map<string, { by: number[]; count: number }>();
  for (const r of rows) {
    if (!r.categoryId) continue;
    const info = ctx.categories.get(r.categoryId);
    if (!info || (info.defaultKey && FIXED_DEFAULT_KEYS.has(info.defaultKey))) {
      continue;
    }
    const entry = byCategory.get(r.categoryId) ?? {
      by: [0, 0, 0, 0, 0, 0, 0],
      count: 0,
    };
    entry.by[weekdayIndex(r.date)] += r.amountMinor;
    entry.count += 1;
    byCategory.set(r.categoryId, entry);
  }

  let best: {
    categoryId: string;
    share: number;
    days: number[];
    count: number;
  } | null = null;
  for (const [categoryId, { by, count }] of byCategory) {
    if (count < MIN_ENTRIES) continue;
    const total = by.reduce((a, b) => a + b, 0);
    if (total <= 0) continue;
    const ranked = by
      .map((v, i) => [v, i] as const)
      .sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    const two = ranked[0][0] + ranked[1][0];
    if (two * 100 < total * MIN_TWO_DAY_SHARE_PERCENT) continue;
    const share = divideRounded(two * 100, total);
    if (!best || share > best.share) {
      best = {
        categoryId,
        share,
        days: [ranked[0][1], ranked[1][1]].sort((a, b) => a - b),
        count,
      };
    }
  }
  if (!best) return null;

  const name = ctx.categories.get(best.categoryId)?.name ?? '';
  return {
    key: `weekday:${best.categoryId}:${ctx.period}:${ctx.full.from}`,
    rule: 'weekday',
    contentKey: 'observation.weekday',
    vars: {
      share: best.share,
      category: name,
      days: `${NAMES[best.days[0]]} and ${NAMES[best.days[1]]}`,
    },
    basedOn: {
      count: best.count,
      scope: name,
      from,
      to,
      baseline: false,
      unit: ctx.period,
    },
    evidence: { from, to, direction: 'expense', categoryId: best.categoryId },
    explainKey: 'concept.breakdown',
  };
};
