import type { PrismaService } from '../../prisma/prisma.service';
import { liveScope } from '../../transactions/scope';
import { flowOf, spendingWhere } from '../../transactions/totals';
import { fromDateOnly, toDateOnly } from '../../common/calendar';
import type { DateWindow } from './types';

export interface WindowTotals {
  incomeMinor: number;
  expenseMinor: number;
  /** Live entries of both directions. */
  count: number;
  expenseCount: number;
  /** Money out by category; the null key is uncategorised. */
  expenseByCategory: Map<string | null, { amountMinor: number; count: number }>;
}

/**
 * Totals for a window of dates, for one user, memoised per request so a
 * dozen rules reading the same period cost one query. Always starts from
 * liveScope, so deleted entries and other people's entries cannot count.
 */
export class AggregateReader {
  private readonly cache = new Map<string, Promise<WindowTotals>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly userId: string,
  ) {}

  window(w: DateWindow): Promise<WindowTotals> {
    const key = `${w.from}..${w.to}`;
    let hit = this.cache.get(key);
    if (!hit) {
      hit = this.load(w);
      this.cache.set(key, hit);
    }
    return hit;
  }

  /** The single largest live expense in the window, leaving out the given categories. */
  async largestExpense(w: DateWindow, excludeCategoryIds: string[]) {
    const row = await this.prisma.transaction.findFirst({
      where: {
        ...liveScope(this.userId),
        // Story 10.5: spending only, so a lump-sum investment is not a one-off purchase.
        AND: [
          spendingWhere,
          ...(excludeCategoryIds.length
            ? [
                {
                  OR: [
                    { categoryId: null },
                    { categoryId: { notIn: excludeCategoryIds } },
                  ],
                },
              ]
            : []),
        ],
        txnDate: { gte: toDateOnly(w.from), lte: toDateOnly(w.to) },
      },
      orderBy: [{ amountMinor: 'desc' }, { id: 'asc' }],
    });
    return row
      ? {
          id: row.id,
          amountMinor: Number(row.amountMinor),
          merchant: row.merchant,
          categoryId: row.categoryId,
          date: fromDateOnly(row.txnDate),
        }
      : null;
  }

  /** Every live expense in the window, for rules that look at days of the week. */
  async expenseRows(w: DateWindow) {
    const rows = await this.prisma.transaction.findMany({
      where: {
        ...liveScope(this.userId),
        ...spendingWhere,
        txnDate: { gte: toDateOnly(w.from), lte: toDateOnly(w.to) },
      },
      select: { categoryId: true, txnDate: true, amountMinor: true },
      take: 20_000,
    });
    return rows.map((r) => ({
      categoryId: r.categoryId,
      date: fromDateOnly(r.txnDate),
      amountMinor: Number(r.amountMinor),
    }));
  }

  private async load(w: DateWindow): Promise<WindowTotals> {
    const [groups, categories] = await Promise.all([
      this.prisma.transaction.groupBy({
        by: ['direction', 'categoryId'],
        where: {
          ...liveScope(this.userId),
          txnDate: { gte: toDateOnly(w.from), lte: toDateOnly(w.to) },
        },
        _sum: { amountMinor: true },
        _count: { _all: true },
      }),
      this.prisma.category.findMany({
        where: { userId: this.userId },
        select: { id: true, type: true },
      }),
    ]);
    const typeOf = new Map(categories.map((c) => [c.id, c.type]));
    const out: WindowTotals = {
      incomeMinor: 0,
      expenseMinor: 0,
      count: 0,
      expenseCount: 0,
      expenseByCategory: new Map(),
    };
    for (const g of groups) {
      const amount = Number(g._sum.amountMinor ?? 0n);
      out.count += g._count._all;
      // Story 10.5: investing and transfers are neither spending nor income here.
      const flow = flowOf(
        g.direction,
        g.categoryId ? typeOf.get(g.categoryId) : null,
      );
      if (flow === 'income') {
        out.incomeMinor += amount;
      } else if (flow === 'spending') {
        out.expenseMinor += amount;
        out.expenseCount += g._count._all;
        out.expenseByCategory.set(g.categoryId, {
          amountMinor: amount,
          count: g._count._all,
        });
      }
    }
    return out;
  }
}
