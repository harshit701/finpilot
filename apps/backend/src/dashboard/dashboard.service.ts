import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { liveScope } from '../transactions/scope';
import {
  daysBetweenInclusive,
  fromDateOnly,
  periodRange,
  shiftPeriod,
  toDateOnly,
  todayInIST,
  type Period,
} from '../common/calendar';
import { allocateShares } from '../common/money';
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

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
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
    const build = (direction: 'EXPENSE' | 'INCOME'): BreakdownEntry[] => {
      const rows = groups
        .filter((g) => g.direction === direction)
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

    const expense = build('EXPENSE');
    const income = build('INCOME');
    const sum = (entries: BreakdownEntry[]) =>
      entries.reduce((a, e) => a + e.amountMinor, 0);
    const count = groups.reduce((a, g) => a + g._count._all, 0);
    const incomeMinor = sum(income);
    const expenseMinor = sum(expense);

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
        count,
      },
      breakdown: { expense, income },
      // Story 6.5: describes the data, never the person; see src/completeness.
      completeness: await this.completeness.forPeriod(
        userId,
        period,
        range,
        today,
      ),
    };
  }
}
