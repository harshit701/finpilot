import { daysBetweenInclusive } from '../../../common/calendar';
import { divideRounded } from '../../../common/money';
import type { Rule } from '../types';
import { windowText } from './util';

/** A newly registered person is not told their data looks thin; of course it does. */
const MIN_HISTORY_DAYS = 30;
/** The stretch looked at must be long enough for a monthly figure to mean something. */
const MIN_WINDOW_DAYS = 14;
const MIN_ENTRIES = 3;
/** Recorded spending below this share of income for the same stretch is "far apart". */
const FAR_APART_PERCENT = 25;
/** Days in an average month, as tenths, so proration stays in integers. */
const DAYS_PER_MONTH_TENTHS = 304;

/**
 * Logged spending is far below the income on the person's own profile
 * (Story 7.3, the Story 6.5 signal as an observation). It describes the
 * figures, never the person, and stays silent without a stated income,
 * because completeness cannot be judged that way and the app does not
 * pretend otherwise. Income marked irregular changes the phrasing, since a
 * monthly figure means less to them.
 */
export const loggedLow: Rule = async (ctx) => {
  const income = ctx.profile.monthlyIncomeMinor;
  if (!income || income <= 0 || !ctx.earliest) return null;
  if (daysBetweenInclusive(ctx.earliest, ctx.today) < MIN_HISTORY_DAYS) {
    return null;
  }

  const from =
    ctx.earliest > ctx.current.from ? ctx.earliest : ctx.current.from;
  const to = ctx.current.to;
  if (from > to) return null;
  const days = daysBetweenInclusive(from, to);
  if (days < MIN_WINDOW_DAYS) return null;

  const spent = await ctx.agg.window({ from, to });
  if (spent.count < MIN_ENTRIES) return null;

  // Income for the same number of days, from the monthly figure on the profile.
  const expected = divideRounded(income * days * 10, DAYS_PER_MONTH_TENTHS);
  if (spent.expenseMinor * 100 >= expected * FAR_APART_PERCENT) return null;

  return {
    key: `logged_low:${ctx.period}:${ctx.full.from}`,
    rule: 'logged_low',
    contentKey: 'observation.logged_low',
    vars: {
      window: windowText(from, to, ctx.today),
      expense: spent.expenseMinor,
      income,
      irregular: ctx.profile.incomeRegularity === 'IRREGULAR',
    },
    basedOn: {
      count: spent.count,
      scope: 'everything recorded',
      from,
      to,
      baseline: false,
      unit: ctx.period,
    },
    evidence: { from, to },
    explainKey: 'concept.money_out',
  };
};
