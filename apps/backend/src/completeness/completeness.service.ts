import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { liveScope } from '../transactions/scope';
import { spendingWhere } from '../transactions/totals';
import {
  fromDateOnly,
  periodRange,
  todayInIST,
  toDateOnly,
  type Period,
} from '../common/calendar';
import {
  assessCompleteness,
  type CompletenessReason,
  type CompletenessStatus,
  type IncomeBasis,
} from './completeness.logic';
import { buildMessage, type CompletenessMessage } from './completeness.copy';

export interface CompletenessState {
  status: CompletenessStatus;
  /** Whether the income comparison could be made at all. */
  incomeBasis: IncomeBasis;
  /** Structured facts, so Epic 7 and Epic 8 can phrase themselves. */
  reasons: CompletenessReason[];
  /** Ready-to-show wording; null when nothing is raised. */
  message: CompletenessMessage | null;
  /** The person hid the note for this period. State is still readable. */
  dismissed: boolean;
  /** Stable key for this period, e.g. "month:2026-12-01". */
  periodKey: string;
}

export const periodKeyFor = (period: Period, from: string) =>
  `${period}:${from}`;

@Injectable()
export class CompletenessService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Completeness for the period containing `anchor` (default: now). This is
   * the method other modules inject: the dashboard today, understanding and
   * goals later, each phrasing itself from `status` and `reasons`.
   */
  async get(
    userId: string,
    period: Period,
    anchor?: string,
  ): Promise<CompletenessState> {
    const today = todayInIST();
    const effective = anchor && anchor < today ? anchor : today;
    const range = periodRange(period, effective);
    return this.forPeriod(userId, period, range, today);
  }

  async forPeriod(
    userId: string,
    period: Period,
    range: { from: string; to: string },
    today: string = todayInIST(),
  ): Promise<CompletenessState> {
    const periodKey = periodKeyFor(period, range.from);

    const [user, earliest, dismissal] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { monthlyIncomeMinor: true, incomeRegularity: true },
      }),
      this.prisma.transaction.aggregate({
        where: liveScope(userId),
        _min: { txnDate: true },
      }),
      this.prisma.completenessDismissal.findUnique({
        where: { userId_periodKey: { userId, periodKey } },
      }),
    ]);

    const earliestDate = earliest._min.txnDate
      ? fromDateOnly(earliest._min.txnDate)
      : null;

    // Only the part of the period that can hold entries is looked at.
    let window: { from: string; to: string } | null = null;
    if (earliestDate) {
      const from = range.from > earliestDate ? range.from : earliestDate;
      const to = range.to < today ? range.to : today;
      if (from <= to) window = { from, to };
    }

    let spentMinor = 0;
    let activeDates: string[] = [];
    if (window) {
      const where = {
        ...liveScope(userId),
        txnDate: { gte: toDateOnly(window.from), lte: toDateOnly(window.to) },
      };
      const [spent, days] = await Promise.all([
        this.prisma.transaction.aggregate({
          where: { ...where, ...spendingWhere },
          _sum: { amountMinor: true },
        }),
        this.prisma.transaction.groupBy({ by: ['txnDate'], where }),
      ]);
      spentMinor = Number(spent._sum.amountMinor ?? 0n);
      activeDates = days.map((d) => fromDateOnly(d.txnDate));
    }

    const assessment = assessCompleteness({
      today,
      earliestDate,
      window,
      spentMinor,
      activeDates,
      monthlyIncomeMinor:
        user?.monthlyIncomeMinor == null ? null : user.monthlyIncomeMinor,
      incomeRegularity: user?.incomeRegularity ?? null,
    });

    return {
      status: assessment.status,
      incomeBasis: assessment.incomeBasis,
      reasons: assessment.reasons,
      message: buildMessage(assessment.reasons, assessment.incomeBasis),
      dismissed: !!dismissal,
      periodKey,
    };
  }

  /** Hide the note for one period. Idempotent; other periods are unaffected. */
  async dismiss(
    userId: string,
    period: Period,
    anchor?: string,
  ): Promise<CompletenessState> {
    const today = todayInIST();
    const effective = anchor && anchor < today ? anchor : today;
    const range = periodRange(period, effective);
    const periodKey = periodKeyFor(period, range.from);
    await this.prisma.completenessDismissal.upsert({
      where: { userId_periodKey: { userId, periodKey } },
      create: { userId, periodKey },
      update: {},
    });
    return this.forPeriod(userId, period, range, today);
  }
}
