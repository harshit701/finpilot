import { formatRupees } from '../../../common/format';
import type { DateWindow, Rule } from '../types';

const MIN_ENTRIES_PER_PERIOD = 5;
/** Each step must be at least this large (paise), so small wobbles are not a direction. */
const MIN_STEP_MINOR = {
  week: 50_000,
  month: 200_000,
  year: 1_200_000,
} as const;

/**
 * Money left over has moved the same way across four periods in a row (Story
 * 7.3). Four periods, each with enough entries and each step a real one: a
 * single unusual month cannot produce a "trend". When the current period is
 * unfinished, only finished periods are used.
 */
export const surplusDirection: Rule = async (ctx) => {
  if (!ctx.earliest) return null;
  const windows: DateWindow[] = ctx.current.inProgress
    ? [4, 3, 2, 1].map((n) => ctx.earlier(n))
    : [ctx.earlier(3), ctx.earlier(2), ctx.earlier(1), ctx.full];
  // Every period must be fully covered by history, not entered part-way through.
  if (ctx.earliest > windows[0].from) return null;

  const totals = await Promise.all(windows.map((w) => ctx.agg.window(w)));
  if (totals.some((t) => t.count < MIN_ENTRIES_PER_PERIOD)) return null;

  const left = totals.map((t) => t.incomeMinor - t.expenseMinor);
  const step = MIN_STEP_MINOR[ctx.period];
  const steps = left.slice(1).map((v, i) => v - left[i]);
  const rising = steps.every((d) => d >= step);
  const falling = steps.every((d) => d <= -step);
  if (!rising && !falling) return null;

  const first = windows[0];
  const last = windows[windows.length - 1];
  return {
    key: `surplus_direction:${ctx.period}:${last.from}`,
    rule: 'surplus_direction',
    contentKey: 'observation.surplus_direction',
    vars: {
      rising,
      unit: ctx.period,
      values: left.map(formatRupees).join(', '),
    },
    basedOn: {
      count: totals.reduce((n, t) => n + t.count, 0),
      scope: `the last four ${ctx.period}s`,
      from: first.from,
      to: last.to,
      baseline: false,
      unit: ctx.period,
    },
    evidence: { from: first.from, to: last.to },
    explainKey: 'concept.surplus',
  };
};
