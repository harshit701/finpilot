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
import { CreateGoalDto, UpdateGoalDto } from './dto/goal.dto';

export const GOAL_NOT_FOUND = 'Goal not found.';
export const TARGET_DATE_AHEAD =
  'targetDate must be a date still ahead of today, or left empty';

/** What every goal in one response is estimated from. */
interface SharedBasis {
  basis: Basis;
  spend: CategorySpend[];
}

@Injectable()
export class GoalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly completeness: CompletenessService,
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
    const shared = await this.sharedBasis(userId);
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

  // ---------------------------------------------------------------------

  private requireFuture(date: string | null | undefined) {
    if (date && date <= todayInIST()) {
      throw new BadRequestException(TARGET_DATE_AHEAD);
    }
  }

  private async detail(userId: string, row: Goal) {
    const shared = await this.sharedBasis(userId);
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

  /** The last completed months with history behind them, and what was spent where. */
  private async sharedBasis(userId: string): Promise<SharedBasis> {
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
    for (let i = 0; i < BASIS_MONTHS; i++) {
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
    };
  }
}
