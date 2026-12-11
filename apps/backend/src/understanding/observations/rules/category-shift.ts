import { daysBetweenInclusive } from '../../../common/calendar';
import { divideRounded } from '../../../common/money';
import type { Candidate, Rule } from '../types';
import {
  FIXED_DEFAULT_KEYS,
  MIN_MOVEMENT_MINOR,
  medianOfThree,
  periodName,
  windowText,
} from './util';

/** A person needs this much history before any trend-like statement is made. */
const MIN_HISTORY_DAYS = 90;
const MIN_CURRENT_ENTRIES = 5;
const MIN_PERIOD_ENTRIES = 3;
const MIN_CATEGORY_HISTORY_ENTRIES = 3;
/** The movement against the usual level must be at least this share of it. */
const MIN_MOVEMENT_PERCENT = 30;

/**
 * A category has moved materially against its own recent baseline (Story
 * 7.3, rule 1). The baseline is the median of the same stretch of the three
 * periods before, so a single unusual period cannot define "usual". The rule
 * stays silent unless it has enough to be right: 90 days of history, a few
 * entries in each period, and the category itself present in the baseline.
 */
export const categoryShift: Rule = async (ctx) => {
  if (!ctx.earliest) return null;
  if (daysBetweenInclusive(ctx.earliest, ctx.today) < MIN_HISTORY_DAYS) {
    return null;
  }

  const current = await ctx.agg.window(ctx.current);
  if (current.count < MIN_CURRENT_ENTRIES) return null;

  const priors = await Promise.all(
    [1, 2, 3].map((n) => ctx.agg.window(ctx.previous(n))),
  );
  if (priors.some((p) => p.count < MIN_PERIOD_ENTRIES)) return null;

  let best: {
    categoryId: string;
    name: string;
    amount: number;
    baseline: number;
    diff: number;
    count: number;
  } | null = null;

  for (const [categoryId, now] of current.expenseByCategory) {
    if (categoryId === null) continue; // Uncategorised is not a subject.
    const info = ctx.categories.get(categoryId);
    if (!info) continue;
    if (info.defaultKey && FIXED_DEFAULT_KEYS.has(info.defaultKey)) continue;

    const [a, b, c] = priors.map(
      (p) => p.expenseByCategory.get(categoryId)?.amountMinor ?? 0,
    );
    const priorEntries = priors.reduce(
      (n, p) => n + (p.expenseByCategory.get(categoryId)?.count ?? 0),
      0,
    );
    const baseline = medianOfThree(a, b, c);
    if (priorEntries < MIN_CATEGORY_HISTORY_ENTRIES || baseline <= 0) continue;

    const diff = now.amountMinor - baseline;
    if (Math.abs(diff) < MIN_MOVEMENT_MINOR) continue;
    if (Math.abs(divideRounded(diff * 100, baseline)) < MIN_MOVEMENT_PERCENT) {
      continue;
    }
    if (!best || Math.abs(diff) > Math.abs(best.diff)) {
      best = {
        categoryId,
        name: info.name,
        amount: now.amountMinor,
        baseline,
        diff,
        count: now.count,
      };
    }
  }
  if (!best) return null;

  const { from, to } = ctx.current;
  const candidate: Candidate = {
    key: `category_shift:${best.categoryId}:${ctx.period}:${ctx.full.from}`,
    rule: 'category_shift',
    contentKey: 'observation.category_shift',
    vars: {
      category: best.name,
      amount: best.amount,
      baseline: best.baseline,
      difference: Math.abs(best.diff),
      higher: best.diff > 0,
      inProgress: ctx.current.inProgress,
      unit: ctx.period,
      window: windowText(from, to, ctx.today),
      periodName: periodName(ctx.period, ctx.full.from, ctx.today),
    },
    basedOn: {
      count: best.count,
      scope: best.name,
      from,
      to,
      baseline: true,
      unit: ctx.period,
    },
    evidence: { from, to, direction: 'expense', categoryId: best.categoryId },
    explainKey: 'concept.comparison',
  };
  return candidate;
};
