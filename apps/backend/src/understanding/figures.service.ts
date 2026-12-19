import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { liveScope } from '../transactions/scope';
import { spendingWhere, summariseFlows } from '../transactions/totals';
import {
  endOfMonth,
  startOfMonth,
  toDateOnly,
  todayInIST,
  addDays,
} from '../common/calendar';
import { divideRounded } from '../common/money';
import { formatMonthYear } from '../common/format';
import type { TemplateVars } from './content/template';
import { DeclarationService } from '../declaration/declaration.service';
import type { CoverValue } from '../declaration/dto/declaration.dto';

const COVER: Record<CoverValue, 'yes' | 'no' | 'unsure'> = {
  YES: 'yes',
  NO: 'no',
  UNSURE: 'unsure',
};
const coverOf = (value: CoverValue | null) => (value ? COVER[value] : null);

/**
 * Facts a person has declared (Epic 4), read from the declaration store. A
 * field left unanswered is null, and each piece of content then falls back
 * to its general form, which is complete on its own.
 */
export interface DeclaredFacts {
  savingsMinor: number | null;
  obligationsMinor: number | null;
  healthCover: 'yes' | 'no' | 'unsure' | null;
  termCover: 'yes' | 'no' | 'unsure' | null;
}

interface MonthTotals {
  from: string;
  incomeMinor: number;
  expenseMinor: number;
  count: number;
}

/**
 * Step 2 of content resolution (System Design): gathers whatever personal
 * figures templates can use. Each is optional independently, and an absent
 * figure is simply left out so the template's general form is used.
 */
@Injectable()
export class FiguresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly declaration: DeclarationService,
  ) {}

  /**
   * What the person told us in the declaration flow (Stories 4.1-4.3, 7.4).
   * An aged answer is still used: the content says "you said", so it never
   * asserts the fact as current.
   */
  async declared(userId: string): Promise<DeclaredFacts> {
    const view = await this.declaration.get(userId);
    return {
      savingsMinor: view.savedMinor.value,
      obligationsMinor: view.obligations.totalMinor,
      healthCover: coverOf(view.healthCover.value),
      termCover: coverOf(view.termCover.value),
    };
  }

  private async month(userId: string, from: string): Promise<MonthTotals> {
    const groups = await this.prisma.transaction.groupBy({
      by: ['direction', 'categoryId'],
      where: {
        ...liveScope(userId),
        txnDate: {
          gte: toDateOnly(from),
          lte: toDateOnly(endOfMonth(from)),
        },
      },
      _sum: { amountMinor: true },
      _count: { _all: true },
    });
    const categories = await this.prisma.category.findMany({
      where: { userId },
      select: { id: true, type: true },
    });
    const types = new Map(categories.map((c) => [c.id, c.type]));
    const flows = summariseFlows(
      groups.map((g) => ({
        direction: g.direction,
        categoryId: g.categoryId,
        amountMinor: Number(g._sum.amountMinor ?? 0n),
      })),
      (id) => types.get(id),
    );
    return {
      from,
      incomeMinor: flows.incomeMinor,
      expenseMinor: flows.spendingMinor,
      count: groups.reduce((a, g) => a + g._count._all, 0),
    };
  }

  /** Variables for every template that uses a person's own figures. */
  async gather(userId: string): Promise<TemplateVars> {
    const [user, declared] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { monthlyIncomeMinor: true, dependants: true },
      }),
      this.declared(userId),
    ]);

    // The three most recent complete calendar months.
    const thisMonth = startOfMonth(todayInIST());
    const starts: string[] = [];
    let cursor = thisMonth;
    for (let i = 0; i < 3; i++) {
      cursor = startOfMonth(addDays(cursor, -1));
      starts.push(cursor);
    }
    const months = await Promise.all(starts.map((s) => this.month(userId, s)));
    const withData = months.filter((m) => m.count > 0);

    const vars: TemplateVars = {};

    // The most recent complete month that has entries.
    const ref = withData[0];
    if (ref) {
      const left = ref.incomeMinor - ref.expenseMinor;
      vars.refMonth = formatMonthYear(ref.from);
      vars.refIn = ref.incomeMinor;
      vars.refOut = ref.expenseMinor;
      vars.refLeft = left;
      vars.refLeftNegative = left < 0;
      vars.refLeftZero = left === 0;
      // A month with no income (or spending) recorded has nothing to state
      // for that figure; the general form is used instead of "₹0".
      vars.refIncome = ref.incomeMinor > 0 ? ref.incomeMinor : null;
      vars.refExpense = ref.expenseMinor > 0 ? ref.expenseMinor : null;

      const top = await this.topCategory(userId, ref.from, ref.expenseMinor);
      if (top) {
        vars.topCategory = top.name;
        vars.topAmount = top.amountMinor;
        vars.topShare = top.share;
      }
    }

    // A usual month of spending needs at least two months with spending.
    const spend = withData
      .map((m) => m.expenseMinor)
      .filter((v) => v > 0)
      .sort((a, b) => a - b);
    if (spend.length >= 2) {
      const usual =
        spend.length === 2 ? divideRounded(spend[0] + spend[1], 2) : spend[1];
      vars.usualExpense = usual;
      vars.usualExpense3 = usual * 3;
      vars.usualExpense6 = usual * 6;
      if (declared.savingsMinor !== null && usual > 0) {
        const tenths = divideRounded(declared.savingsMinor * 10, usual);
        vars.savings = declared.savingsMinor;
        vars.savingsMonths = `${Math.floor(tenths / 10)}.${tenths % 10}`;
      }
    }

    // Profile facts.
    const dep = user?.dependants ?? null;
    if (dep === null) vars.noDependantsAnswer = true;
    else if (dep === 0) vars.noDependants = true;
    else
      vars.dependantsText =
        dep === 1 ? '1 person depends' : `${dep} people depend`;

    if (declared.healthCover) {
      vars.healthYes = declared.healthCover === 'yes';
      vars.healthNo = declared.healthCover === 'no';
      vars.healthUnsure = declared.healthCover === 'unsure';
    }
    if (declared.termCover) {
      vars.termYes = declared.termCover === 'yes';
      vars.termUnsure = declared.termCover === 'unsure';
    }

    if (
      declared.obligationsMinor !== null &&
      user?.monthlyIncomeMinor &&
      user.monthlyIncomeMinor > 0
    ) {
      vars.obligationsTotal = declared.obligationsMinor;
      vars.obligationsShare = divideRounded(
        declared.obligationsMinor * 100,
        user.monthlyIncomeMinor,
      );
    }
    return vars;
  }

  private async topCategory(userId: string, from: string, total: number) {
    if (total <= 0) return null;
    const groups = await this.prisma.transaction.groupBy({
      by: ['categoryId'],
      where: {
        ...liveScope(userId),
        ...spendingWhere,
        txnDate: { gte: toDateOnly(from), lte: toDateOnly(endOfMonth(from)) },
      },
      _sum: { amountMinor: true },
    });
    const ranked = groups
      .map((g) => ({
        categoryId: g.categoryId,
        amountMinor: Number(g._sum.amountMinor ?? 0n),
      }))
      .sort((a, b) => b.amountMinor - a.amountMinor);
    const best = ranked[0];
    if (!best) return null;
    let name = 'Uncategorised';
    if (best.categoryId) {
      const cat = await this.prisma.category.findFirst({
        where: { id: best.categoryId, userId },
        select: { name: true },
      });
      if (cat) name = cat.name;
    }
    return {
      name,
      amountMinor: best.amountMinor,
      share: divideRounded(best.amountMinor * 100, total),
    };
  }
}
