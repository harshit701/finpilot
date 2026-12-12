import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { liveScope } from '../transactions/scope';
import { flowOf, summariseFlows, type Flow } from '../transactions/totals';
import {
  addDays,
  daysBetweenInclusive,
  fromDateOnly,
  periodRange,
  shiftPeriod,
  toDateOnly,
  todayInIST,
  type Period,
} from '../common/calendar';
import type { CategoryType } from '../generated/prisma/client';
import { allocateShares } from '../common/money';
import { entriesText } from '../common/format';
import { windowText } from '../understanding/observations/rules/util';
import { ContentService } from '../understanding/content/content.service';
import {
  changeOf,
  compareCategories,
  whyUnavailable,
  type CategoryChange,
  type CategoryFigure,
} from './comparison';
import { CompletenessService } from '../completeness/completeness.service';

export interface BreakdownEntry {
  /** Null is the uncategorised entry, always listed in its own right. */
  categoryId: string | null;
  name: string;
  colour: string | null;
  amountMinor: number;
  count: number;
  sharePercent: number;
}

const UNCATEGORISED = 'Uncategorised';

type Vars = Record<string, string | number | boolean | null>;

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly content: ContentService,
    private readonly completeness: CompletenessService,
  ) {}

  async get(userId: string, period: Period, anchor?: string) {
    const today = todayInIST();
    // The future has no entries, so an anchor beyond today means "now".
    const effective = anchor && anchor < today ? anchor : today;
    const range = periodRange(period, effective);
    const inProgress = range.to >= today;

    const where = {
      ...liveScope(userId),
      txnDate: { gte: toDateOnly(range.from), lte: toDateOnly(range.to) },
    };

    const [earliest, groups, categories] = await Promise.all([
      this.prisma.transaction.aggregate({
        where: liveScope(userId),
        _min: { txnDate: true },
      }),
      this.prisma.transaction.groupBy({
        by: ['direction', 'categoryId'],
        where,
        _sum: { amountMinor: true },
        _count: { _all: true },
      }),
      this.prisma.category.findMany({ where: { userId } }),
    ]);

    const earliestDate = earliest._min.txnDate
      ? fromDateOnly(earliest._min.txnDate)
      : null;

    const byId = new Map(categories.map((c) => [c.id, c]));
    const typeOf = (id: string) => byId.get(id)?.type;
    // Spending and income by category; investing and transfers sit outside both.
    const build = (flow: 'spending' | 'income'): BreakdownEntry[] => {
      const rows = groups
        .filter(
          (g) =>
            flowOf(g.direction, g.categoryId ? typeOf(g.categoryId) : null) ===
            flow,
        )
        .map((g) => {
          const category = g.categoryId ? byId.get(g.categoryId) : undefined;
          return {
            categoryId: g.categoryId,
            name: category?.name ?? UNCATEGORISED,
            colour: category?.colour ?? null,
            amountMinor: Number(g._sum.amountMinor ?? 0n),
            count: g._count._all,
          };
        })
        // Amount first; name then id make the order total and repeatable.
        .sort(
          (a, b) =>
            b.amountMinor - a.amountMinor ||
            a.name.localeCompare(b.name) ||
            (a.categoryId ?? '').localeCompare(b.categoryId ?? ''),
        );
      const shares = allocateShares(rows.map((r) => r.amountMinor));
      return rows.map((r, i) => ({ ...r, sharePercent: shares[i] }));
    };

    const expense = build('spending');
    const income = build('income');
    const sum = (entries: BreakdownEntry[]) =>
      entries.reduce((a, e) => a + e.amountMinor, 0);
    const count = groups.reduce((a, g) => a + g._count._all, 0);
    const incomeMinor = sum(income);
    const expenseMinor = sum(expense);
    const investingCount = groups
      .filter(
        (g) =>
          (g.categoryId ? typeOf(g.categoryId) : null) === 'INVESTING',
      )
      .reduce((a, g) => a + g._count._all, 0);
    const flows = summariseFlows(
      groups.map((g) => ({
        direction: g.direction,
        categoryId: g.categoryId,
        amountMinor: Number(g._sum.amountMinor ?? 0n),
      })),
      typeOf,
    );

    const comparison = await this.compare({
      userId,
      period,
      effective,
      today,
      range,
      inProgress,
      earliestDate,
      totals: { incomeMinor, expenseMinor, count },
      expense,
      income,
      byId,
    });

    return {
      period,
      range: {
        ...range,
        isCurrent: inProgress,
        inProgress,
        elapsedDays: inProgress
          ? daysBetweenInclusive(range.from, today)
          : range.days,
        prevAnchor:
          earliestDate && range.from > earliestDate
            ? shiftPeriod(period, effective, -1)
            : null,
        nextAnchor: inProgress ? null : shiftPeriod(period, effective, 1),
      },
      earliestDate,
      totals: {
        incomeMinor,
        expenseMinor,
        // Plain signed difference; the sign is information, not a verdict.
        surplusMinor: incomeMinor - expenseMinor,
        // Story 10.2: how the difference was used. Transfers are in none of these.
        investedNetMinor: flows.investedNetMinor,
        keptAsCashMinor: flows.keptAsCashMinor,
        movedBetweenAccountsMinor: flows.transferMinor,
        investingCount,
        count,
      },
      breakdown: { expense, income },
      comparison,
      // Story 6.5: describes the data, never the person; see src/completeness.
      completeness: await this.completeness.forPeriod(
        userId,
        period,
        range,
        today,
      ),
    };
  }

  /**
   * Story 6.4. Compares this period with the equivalent previous one, like
   * for like while the current period is still in progress, and says so
   * plainly when a comparison would not mean anything.
   */
  private async compare(input: {
    userId: string;
    period: Period;
    effective: string;
    today: string;
    range: { from: string; to: string; days: number };
    inProgress: boolean;
    earliestDate: string | null;
    totals: { incomeMinor: number; expenseMinor: number; count: number };
    expense: BreakdownEntry[];
    income: BreakdownEntry[];
    byId: Map<
      string,
      { name: string; colour: string | null; type: CategoryType }
    >;
  }) {
    const { userId, period, range, inProgress, earliestDate } = input;
    const prevFull = periodRange(
      period,
      shiftPeriod(period, input.effective, -1),
    );
    const currentTo = inProgress ? input.today : range.to;
    const currentDays = daysBetweenInclusive(range.from, currentTo);
    // The same elapsed stretch of the earlier period, never beyond its end.
    const clipped = addDays(prevFull.from, currentDays - 1);
    const prevTo = inProgress && clipped < prevFull.to ? clipped : prevFull.to;
    const prevDays = daysBetweenInclusive(prevFull.from, prevTo);
    const lengthDiffers = prevDays !== currentDays;

    const base = {
      current: { from: range.from, to: currentTo, days: currentDays },
      previous: {
        from: prevFull.from,
        to: prevTo,
        days: prevDays,
        periodFrom: prevFull.from,
        periodTo: prevFull.to,
      },
      likeForLike: inProgress,
      lengthDiffers,
    };

    const hasEarlier = earliestDate !== null && earliestDate <= prevTo;
    const groups = hasEarlier
      ? await this.prisma.transaction.groupBy({
          by: ['direction', 'categoryId'],
          where: {
            ...liveScope(userId),
            txnDate: {
              gte: toDateOnly(prevFull.from),
              lte: toDateOnly(prevTo),
            },
          },
          _sum: { amountMinor: true },
          _count: { _all: true },
        })
      : [];
    const prevCount = groups.reduce((a, g) => a + g._count._all, 0);

    const reason = whyUnavailable({
      earliestDate,
      previousFrom: prevFull.from,
      previousTo: prevTo,
      previousCount: prevCount,
      currentCount: input.totals.count,
    });
    const vars: Vars = {
      unit: period,
      currentWindow: windowText(range.from, currentTo, input.today),
      previousWindow: windowText(prevFull.from, prevTo, input.today),
      currentDays,
      previousDays: prevDays,
      earliest: earliestDate,
      entriesText: entriesText(prevCount),
      one: prevCount === 1,
    };

    if (reason) {
      const message = await this.content.text(
        `comparison.unavailable.${reason}`,
        vars,
      );
      return {
        status: 'unavailable' as const,
        reason,
        message,
        ...base,
        notes: [] as string[],
      };
    }

    const flowOfGroup = (g: (typeof groups)[number]): Flow =>
      flowOf(
        g.direction,
        g.categoryId ? input.byId.get(g.categoryId)?.type : null,
      );
    const sumOf = (flow: 'spending' | 'income') =>
      groups
        .filter((g) => flowOfGroup(g) === flow)
        .reduce((a, g) => a + Number(g._sum.amountMinor ?? 0n), 0);
    const prevIncome = sumOf('income');
    const prevExpense = sumOf('spending');

    const previousFigures = (flow: 'spending' | 'income'): CategoryFigure[] =>
      groups
        .filter((g) => flowOfGroup(g) === flow)
        .map((g) => {
          const c = g.categoryId ? input.byId.get(g.categoryId) : undefined;
          return {
            categoryId: g.categoryId,
            name: c?.name ?? UNCATEGORISED,
            colour: c?.colour ?? null,
            amountMinor: Number(g._sum.amountMinor ?? 0n),
          };
        });
    const currentFigures = (entries: BreakdownEntry[]): CategoryFigure[] =>
      entries.map((e) => ({
        categoryId: e.categoryId,
        name: e.name,
        colour: e.colour,
        amountMinor: e.amountMinor,
      }));

    const incomeChange = changeOf(input.totals.incomeMinor, prevIncome);
    const expenseChange = changeOf(input.totals.expenseMinor, prevExpense);
    const surplusChange = changeOf(
      input.totals.incomeMinor - input.totals.expenseMinor,
      prevIncome - prevExpense,
      false,
    );
    const catExpense = compareCategories(
      currentFigures(input.expense),
      previousFigures('spending'),
    );
    const catIncome = compareCategories(
      currentFigures(input.income),
      previousFigures('income'),
    );

    // Every sentence comes from the content store, in one query.
    const requests: { key: string; vars: Vars }[] = [];
    const slots: { kind: string; index: number }[] = [];
    const ask = (kind: string, index: number, key: string, extra: Vars) => {
      requests.push({ key, vars: { ...vars, ...extra } });
      slots.push({ kind, index });
    };
    if (inProgress) ask('note', 0, 'comparison.like_for_like', {});
    if (lengthDiffers) ask('note', 1, 'comparison.length_differs', {});
    if (incomeChange.state === 'previous_zero') {
      ask('total:income', 0, 'comparison.previous_zero', { what: 'money in' });
    }
    if (expenseChange.state === 'previous_zero') {
      ask('total:expense', 0, 'comparison.previous_zero', {
        what: 'money out',
      });
    }
    const groupsOfRows = [
      ['cat:expense', catExpense],
      ['cat:income', catIncome],
    ] as const;
    for (const [kind, rows] of groupsOfRows) {
      rows.forEach((r, i) => {
        if (r.categoryState === 'new') {
          ask(kind, i, 'comparison.category_new', {});
        } else if (r.categoryState === 'none_now') {
          ask(kind, i, 'comparison.category_none_now', {
            previous: r.previousMinor,
          });
        }
      });
    }
    const resolved = await this.content.resolveMany(requests);
    const notes: string[] = [];
    const totalNotes: Record<string, string> = {};
    const catNotes = new Map<string, string>();
    resolved.forEach((r, i) => {
      if (!r) return;
      const text = r.paragraphs.join(' ');
      const { kind, index } = slots[i];
      if (kind === 'note') notes[index] = text;
      else if (kind.startsWith('total:')) totalNotes[kind.slice(6)] = text;
      else catNotes.set(`${kind}:${index}`, text);
    });
    const withNotes = (
      kind: string,
      rows: Omit<CategoryChange, 'note'>[],
    ): CategoryChange[] =>
      rows.map((r, i) => ({
        ...r,
        note: catNotes.get(`${kind}:${i}`) ?? null,
      }));

    return {
      status: 'available' as const,
      reason: null,
      message: null,
      ...base,
      notes: notes.filter((n): n is string => typeof n === 'string'),
      totals: {
        income: { ...incomeChange, note: totalNotes.income ?? null },
        expense: { ...expenseChange, note: totalNotes.expense ?? null },
        surplus: { ...surplusChange, note: null },
      },
      categories: {
        expense: withNotes('cat:expense', catExpense),
        income: withNotes('cat:income', catIncome),
      },
    };
  }
}
