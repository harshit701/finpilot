import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CompletenessService } from '../completeness/completeness.service';
import type { Goal, Prisma } from '../generated/prisma/client';
import { flowOf, summariseFlows } from '../transactions/totals';
import { liveScope } from '../transactions/scope';
import {
  fromDateOnly,
  periodRange,
  shiftPeriod,
  toDateOnly,
  todayInIST,
} from '../common/calendar';
import {
  BASIS_MONTHS,
  buildBasis,
  completenessSignals,
  buildConnection,
  buildProgress,
  buildProjection,
  compareToTarget,
  explore,
  type Basis,
  type BasisMonth,
  type CategorySpend,
} from './goal-math';
import { CreateGoalDto, UpdateGoalDto, WhatIfQueryDto } from './dto/goal.dto';
import { FeaturesService } from '../features/features.service';
import { buildRange, RANGE_MONTHS } from './goal-range';

export const GOAL_NOT_FOUND = 'Goal not found.';
export const TARGET_DATE_AHEAD =
  'targetDate must be a date still ahead of today, or left empty';

/** What every goal in one response is estimated from. */
interface SharedBasis {
  basis: Basis;
  spend: CategorySpend[];
  /** Story 12.6: money left in up to six recent months; only while the range is on. */
  rangeSurpluses?: number[];
}

@Injectable()
export class GoalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly completeness: CompletenessService,
    private readonly features: FeaturesService,
  ) {}

  /** The one place a goal query is scoped: the caller's own goals only. */
  private async owned(userId: string, id: string): Promise<Goal> {
    const goal = await this.prisma.goal.findFirst({ where: { id, userId } });
    if (!goal) throw new NotFoundException(GOAL_NOT_FOUND);
    return goal;
  }

  async create(userId: string, dto: CreateGoalDto) {
    this.requireFuture(dto.targetDate);
    const row = await this.prisma.goal.create({
      data: {
        userId,
        name: dto.name,
        targetAmountMinor: BigInt(dto.targetAmountMinor),
        savedAmountMinor: BigInt(dto.savedAmountMinor ?? 0),
        targetDate: dto.targetDate ? toDateOnly(dto.targetDate) : null,
        note: dto.note ?? null,
      },
    });
    return this.detail(userId, row);
  }

  async list(userId: string) {
    const rows = await this.prisma.goal.findMany({
      where: { userId },
      // A total order: nothing here ranks one goal above another.
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const shared = await this.withRange(userId);
    const items = await Promise.all(
      rows.map((row) => this.view(userId, row, shared)),
    );
    return {
      items,
      basis: shared.basis,
      sharedSurplus: this.sharedNote(rows),
    };
  }

  async get(userId: string, id: string) {
    return this.detail(userId, await this.owned(userId, id));
  }

  async update(userId: string, id: string, dto: UpdateGoalDto) {
    const current = await this.owned(userId, id);

    const data: Prisma.GoalUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.targetAmountMinor !== undefined) {
      data.targetAmountMinor = BigInt(dto.targetAmountMinor);
    }
    if (dto.savedAmountMinor !== undefined) {
      data.savedAmountMinor = BigInt(dto.savedAmountMinor);
    }
    if (dto.note !== undefined) data.note = dto.note;
    if (dto.targetDate !== undefined) {
      // Only a date the person is changing has to be ahead of today; one
      // that has since passed on its own is a fact, not a problem.
      const unchanged =
        dto.targetDate !== null &&
        current.targetDate !== null &&
        fromDateOnly(current.targetDate) === dto.targetDate;
      if (!unchanged) this.requireFuture(dto.targetDate);
      data.targetDate = dto.targetDate ? toDateOnly(dto.targetDate) : null;
    }
    if (dto.status !== undefined && dto.status !== current.status) {
      data.status = dto.status;
      if (dto.status === 'ACTIVE') data.closedAt = null;
      else if (current.status === 'ACTIVE') data.closedAt = new Date();
    }

    const row = await this.prisma.goal.update({ where: { id }, data });
    return this.detail(userId, row);
  }

  /** Removes the goal and nothing else: no transaction is read or written. */
  async remove(userId: string, id: string) {
    await this.owned(userId, id);
    await this.prisma.goal.delete({ where: { id } });
    return { deleted: true };
  }

  async explore(userId: string, id: string, changeMinor: number) {
    const goal = await this.owned(userId, id);
    const today = todayInIST();
    const shared = await this.sharedBasis(userId);
    const progress = await this.progress(userId, goal, today);
    const baseline = explore({
      remainingMinor: progress.remainingMinor,
      typicalMinor: shared.basis.typicalMinor,
      changeMinor: 0,
      today,
    });
    const adjusted = explore({
      remainingMinor: progress.remainingMinor,
      typicalMinor: shared.basis.typicalMinor,
      changeMinor,
      today,
    });
    return {
      changeMinor,
      typicalMinor: shared.basis.typicalMinor,
      baseline,
      adjusted,
      mayBeIncomplete: shared.basis.mayBeIncomplete,
    };
  }

  /**
   * Story 12.5: what-if on the person's own figures. The person chooses the
   * change; nothing is pre-filled or proposed. Code recalculates money left
   * per month and every active goal's timeline from the same totals as the
   * dashboard. Nothing is written: no entry, no goal, no setting.
   */
  async whatIf(userId: string, q: WhatIfQueryDto) {
    const today = todayInIST();
    const shared = await this.withRange(userId);
    const { basis } = shared;

    let monthlyDeltaMinor = 0;
    let oneOffOutMinor = 0;
    let category: {
      id: string;
      name: string;
      averageMonthlyMinor: number | null;
    } | null = null;

    if (q.change === 'category') {
      const row = await this.prisma.category.findFirst({
        where: { id: q.categoryId ?? '', userId, type: 'EXPENSE' },
      });
      if (!row) throw new NotFoundException('Category not found.');
      const total =
        shared.spend.find((c) => c.categoryId === row.id)?.totalMinor ?? 0;
      category = {
        id: row.id,
        name: row.name,
        averageMonthlyMinor:
          basis.months.length > 0
            ? Math.round(total / basis.months.length)
            : null,
      };
      // More spending leaves less; less spending leaves more.
      monthlyDeltaMinor = -q.amountMinor;
    } else if (q.change === 'income') {
      monthlyDeltaMinor = q.amountMinor;
    } else {
      // A one-off: positive is money going out, negative is money coming in.
      oneOffOutMinor = q.amountMinor;
    }

    const thinBase = basis.monthsAvailable < BASIS_MONTHS;
    const scenarioBasis: Basis = {
      ...basis,
      months: basis.months.map((m) => ({
        ...m,
        surplusMinor: m.surplusMinor + monthlyDeltaMinor,
      })),
      typicalMinor:
        basis.typicalMinor === null
          ? null
          : basis.typicalMinor + monthlyDeltaMinor,
    };

    const goals = await this.prisma.goal.findMany({
      where: { userId, status: 'ACTIVE' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const goalResults = await Promise.all(
      goals.map(async (g) => {
        const progress = await this.progress(userId, g, today);
        const scenarioRemaining = Math.max(
          0,
          progress.remainingMinor + oneOffOutMinor,
        );
        const range = (remaining: number, delta: number) =>
          shared.rangeSurpluses
            ? buildRange({
                remainingMinor: remaining,
                surpluses: shared.rangeSurpluses.map((x) => x + delta),
                today,
              })
            : undefined;
        return {
          id: g.id,
          name: g.name,
          base: {
            remainingMinor: progress.remainingMinor,
            projection: buildProjection({
              remainingMinor: progress.remainingMinor,
              basis,
              today,
            }),
            dateRange: range(progress.remainingMinor, 0),
          },
          scenario: {
            remainingMinor: scenarioRemaining,
            projection: buildProjection({
              remainingMinor: scenarioRemaining,
              basis: scenarioBasis,
              today,
            }),
            dateRange: range(scenarioRemaining, monthlyDeltaMinor),
          },
        };
      }),
    );

    return {
      /** Always true: this is a what-if and nothing here is saved. */
      whatIf: true as const,
      change: q.change,
      amountMinor: q.amountMinor,
      category,
      /** Fewer than three completed months behind the figures (Story 6.5 signal kept below). */
      thinBase,
      basis: {
        months: basis.months,
        monthsAvailable: basis.monthsAvailable,
        monthsRequired: basis.monthsRequired,
        mayBeIncomplete: basis.mayBeIncomplete,
        incompleteReasons: basis.incompleteReasons,
      },
      moneyLeftPerMonth: {
        baseMinor: basis.typicalMinor,
        scenarioMinor: scenarioBasis.typicalMinor,
      },
      oneOffOutMinor,
      goals: goalResults,
    };
  }

  // ---------------------------------------------------------------------

  private requireFuture(date: string | null | undefined) {
    if (date && date <= todayInIST()) {
      throw new BadRequestException(TARGET_DATE_AHEAD);
    }
  }

  private async detail(userId: string, row: Goal) {
    const shared = await this.withRange(userId);
    const active = await this.prisma.goal.count({
      where: { userId, status: 'ACTIVE' },
    });
    return {
      ...(await this.view(userId, row, shared)),
      basis: shared.basis,
      sharedSurplus: { activeGoals: active, applies: active > 1 },
    };
  }

  private sharedNote(rows: Goal[]) {
    const active = rows.filter((r) => r.status === 'ACTIVE').length;
    return { activeGoals: active, applies: active > 1 };
  }

  /**
   * Observed surplus since the goal began: logged income minus logged
   * spending, from live transactions only, so deleting or editing an entry
   * moves it at once. A goal that has been closed stops counting at that day.
   *
   * On the day the goal began, only entries logged after the goal was made
   * count: entries already in the app that morning are part of the money the
   * person had before, which the declared starting amount covers (live test,
   * 20 Dec 2026: a new goal opened at 58%).
   */
  private async progress(userId: string, goal: Goal, today: string) {
    const from = todayInIST(goal.createdAt);
    const to = goal.closedAt ? todayInIST(goal.closedAt) : today;
    const groups =
      from > to
        ? []
        : await this.prisma.transaction.groupBy({
            by: ['direction', 'categoryId'],
            where: {
              ...liveScope(userId),
              txnDate: { gte: toDateOnly(from), lte: toDateOnly(to) },
              NOT: {
                txnDate: toDateOnly(from),
                createdAt: { lt: goal.createdAt },
              },
            },
            _sum: { amountMinor: true },
          });
    const ids = groups.flatMap((g) => (g.categoryId ? [g.categoryId] : []));
    const types = new Map(
      (
        await this.prisma.category.findMany({
          where: { userId, id: { in: [...new Set(ids)] } },
          select: { id: true, type: true },
        })
      ).map((c) => [c.id, c.type]),
    );
    // Story 10.4: money put into investing still counts as progress (it is in
    // the Difference); money moved between accounts does not count at all.
    const flows = summariseFlows(
      groups.map((g) => ({
        direction: g.direction,
        categoryId: g.categoryId,
        amountMinor: Number(g._sum.amountMinor ?? 0n),
      })),
      (id) => types.get(id),
    );
    return buildProgress({
      targetMinor: Number(goal.targetAmountMinor),
      declaredMinor: Number(goal.savedAmountMinor),
      observedSurplusMinor: flows.differenceMinor,
      observedFrom: from,
      observedTo: to,
    });
  }

  /** The shared basis, plus the six-month history a range is drawn from when that switch is on. */
  private async withRange(userId: string): Promise<SharedBasis> {
    const shared = await this.sharedBasis(userId);
    if (!this.features.enabled('goalRange')) return shared;
    const six = await this.sharedBasis(userId, RANGE_MONTHS);
    return {
      ...shared,
      rangeSurpluses: six.basis.months.map((m) => m.surplusMinor),
    };
  }

  /** The last completed months with history behind them, and what was spent where. */
  private async sharedBasis(
    userId: string,
    monthsBack: number = BASIS_MONTHS,
  ): Promise<SharedBasis> {
    const today = todayInIST();
    const earliestRow = await this.prisma.transaction.aggregate({
      where: liveScope(userId),
      _min: { txnDate: true },
    });
    const earliest = earliestRow._min.txnDate
      ? fromDateOnly(earliestRow._min.txnDate)
      : null;

    // The most recent completed months, oldest first.
    const ranges: { from: string; to: string }[] = [];
    let anchor = today;
    for (let i = 0; i < monthsBack; i++) {
      anchor = shiftPeriod('month', anchor, -1);
      ranges.unshift(periodRange('month', anchor));
    }
    // A month before the first entry has no history behind it.
    const eligible = earliest
      ? ranges.filter((r) => r.to >= earliest.slice(0, 7) + '-01')
      : [];

    const [categories, states, ...perMonth] = await Promise.all([
      this.prisma.category.findMany({ where: { userId } }),
      // Story 6.5 read for each month the estimate leans on (Story 8.2).
      Promise.all(
        eligible.map((r) =>
          this.completeness.forPeriod(userId, 'month', r, today),
        ),
      ),
      ...eligible.map((r) =>
        this.prisma.transaction.groupBy({
          by: ['direction', 'categoryId'],
          where: {
            ...liveScope(userId),
            txnDate: { gte: toDateOnly(r.from), lte: toDateOnly(r.to) },
          },
          _sum: { amountMinor: true },
          _count: { _all: true },
        }),
      ),
    ]);
    const byId = new Map(categories.map((c) => [c.id, c]));

    const months: BasisMonth[] = [];
    const totals = new Map<string | null, number>();
    eligible.forEach((range, i) => {
      let incomeMinor = 0;
      let expenseMinor = 0;
      let incomeCount = 0;
      let expenseCount = 0;
      for (const g of perMonth[i]) {
        const amount = Number(g._sum.amountMinor ?? 0n);
        const flow = flowOf(
          g.direction,
          g.categoryId ? byId.get(g.categoryId)?.type : null,
        );
        if (flow === 'income') {
          incomeMinor += amount;
          incomeCount += g._count._all;
        } else if (flow === 'spending') {
          expenseMinor += amount;
          expenseCount += g._count._all;
          totals.set(g.categoryId, (totals.get(g.categoryId) ?? 0) + amount);
        }
      }
      months.push({
        month: range.from.slice(0, 7),
        incomeMinor,
        expenseMinor,
        surplusMinor: incomeMinor - expenseMinor,
        incomeCount,
        expenseCount,
      });
    });

    const spend: CategorySpend[] = [...totals.entries()].map(
      ([categoryId, totalMinor]) => {
        const category = categoryId ? byId.get(categoryId) : undefined;
        return {
          categoryId,
          name: category?.name ?? 'Uncategorised',
          defaultKey: category?.defaultKey ?? null,
          totalMinor,
        };
      },
    );

    return {
      basis: buildBasis(months, earliest, completenessSignals(states)),
      spend,
    };
  }

  private async view(userId: string, row: Goal, shared: SharedBasis) {
    const today = todayInIST();
    const progress = await this.progress(userId, row, today);
    const targetDate = row.targetDate ? fromDateOnly(row.targetDate) : null;
    const active = row.status === 'ACTIVE';

    // Only a goal still being worked towards has a timeline or a connection.
    const projection = active
      ? buildProjection({
          remainingMinor: progress.remainingMinor,
          basis: shared.basis,
          today,
        })
      : null;
    const connection =
      projection && active
        ? buildConnection({
            projection,
            remainingMinor: progress.remainingMinor,
            basis: shared.basis,
            spend: shared.spend,
          })
        : null;

    return {
      id: row.id,
      name: row.name,
      targetAmountMinor: Number(row.targetAmountMinor),
      savedAmountMinor: Number(row.savedAmountMinor),
      targetDate,
      /** A fact, never a status: the date has simply gone by. */
      targetDatePassed: targetDate !== null && targetDate < today,
      note: row.note,
      status: row.status,
      closedAt: row.closedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      progress,
      projection,
      targetComparison: projection
        ? compareToTarget(projection, targetDate)
        : null,
      connection,
      // Story 12.6, only while the range is on: "if the coming months look
      // like the last six".
      ...(shared.rangeSurpluses && active
        ? {
            dateRange: buildRange({
              remainingMinor: progress.remainingMinor,
              surpluses: shared.rangeSurpluses,
              today,
            }),
          }
        : {}),
    };
  }
}
