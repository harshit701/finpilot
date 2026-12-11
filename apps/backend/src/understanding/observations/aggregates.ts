import type { PrismaService } from '../../prisma/prisma.service';
import { liveScope } from '../../transactions/scope';
import { toDateOnly } from '../../common/calendar';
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

  private async load(w: DateWindow): Promise<WindowTotals> {
    const groups = await this.prisma.transaction.groupBy({
      by: ['direction', 'categoryId'],
      where: {
        ...liveScope(this.userId),
        txnDate: { gte: toDateOnly(w.from), lte: toDateOnly(w.to) },
      },
      _sum: { amountMinor: true },
      _count: { _all: true },
    });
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
      if (g.direction === 'INCOME') {
        out.incomeMinor += amount;
      } else {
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
