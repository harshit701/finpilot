import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { liveScope } from '../../transactions/scope';
import { summariseFlows } from '../../transactions/totals';
import {
  addDays,
  endOfMonth,
  fromDateOnly,
  startOfMonth,
  toDateOnly,
  todayInIST,
} from '../../common/calendar';
import { CompletenessService } from '../../completeness/completeness.service';
import { ContentService } from '../content/content.service';
import { FiguresService } from '../figures.service';
import { EducationService } from '../education/education.service';
import { pickTrigger, TRIGGERS, type MomentFacts } from './triggers';

/** A visit: after one lesson is volunteered, none is for this long. */
export const VISIT_HOURS = 12;
/** How far back a month where more went out than came in is looked for. */
const LOOKBACK_MONTHS = 12;

@Injectable()
export class LessonsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly content: ContentService,
    private readonly figures: FiguresService,
    private readonly education: EducationService,
    private readonly completeness: CompletenessService,
  ) {}

  /**
   * The one lesson for this visit, or none. Shown in the app only, never by
   * push or email. Showing it records a read like any other Learn read.
   */
  async moment(userId: string, now = new Date()) {
    const since = new Date(now.getTime() - VISIT_HOURS * 3_600_000);
    const recent = await this.prisma.lessonMoment.findFirst({
      where: { userId, shownAt: { gte: since } },
    });
    if (recent) return { lesson: null };

    const [facts, deliveries] = await Promise.all([
      this.facts(userId),
      this.prisma.educationDelivery.findMany({ where: { userId } }),
    ]);
    const reachable = await this.content.listReachable([
      'essentials',
      'concepts',
    ]);
    const versionOf = new Map(reachable.map((r) => [r.contentKey, r.version]));
    const handled = new Set(
      deliveries
        .filter(
          (d) =>
            d.dismissedAt !== null ||
            d.contentVersion >= (versionOf.get(d.contentKey) ?? Infinity),
        )
        .map((d) => d.contentKey),
    );
    // Content that is not reachable (unreviewed) is never volunteered.
    for (const t of TRIGGERS) {
      if (!versionOf.has(t.contentKey)) handled.add(t.contentKey);
    }

    const trigger = pickTrigger(facts, handled);
    if (!trigger) return { lesson: null };

    const vars = await this.figures.gather(userId);
    const resolved = await this.content.resolve(trigger.contentKey, vars);
    if (!resolved) return { lesson: null };

    await this.education.recordShown(
      userId,
      resolved.contentKey,
      resolved.version,
    );
    await this.prisma.lessonMoment.create({
      data: {
        userId,
        contentKey: resolved.contentKey,
        contentVersion: resolved.version,
        trigger: trigger.id,
        shownAt: now,
      },
    });
    return { lesson: { ...resolved, trigger: trigger.id } };
  }

  /** "This helped", for this key and version only. */
  async helped(userId: string, contentKey: string, contentVersion: number) {
    const shown = await this.prisma.lessonMoment.findFirst({
      where: { userId, contentKey, contentVersion },
    });
    if (!shown) throw new NotFoundException('That lesson was not shown.');
    await this.prisma.lessonFeedback.upsert({
      where: {
        userId_contentKey_contentVersion: {
          userId,
          contentKey,
          contentVersion,
        },
      },
      create: { userId, contentKey, contentVersion, helped: true },
      update: { helped: true },
    });
  }

  async facts(userId: string): Promise<MomentFacts> {
    const scope = liveScope(userId);
    const [investing, transfer, declaration, spentMore] = await Promise.all([
      this.prisma.transaction.count({
        where: { ...scope, category: { type: 'INVESTING' } },
      }),
      this.prisma.transaction.count({
        where: { ...scope, category: { type: 'TRANSFER' } },
      }),
      this.prisma.declaration.findUnique({
        where: { userId },
        select: { healthCover: true },
      }),
      this.spentMoreThanCameIn(userId),
    ]);
    return {
      hasInvesting: investing > 0,
      hasTransfer: transfer > 0,
      spentMoreThanCameIn: spentMore,
      healthCoverUnsure: declaration?.healthCover === 'UNSURE',
    };
  }

  /**
   * A completed month in the last year where money spent was more than money
   * in, using the dashboard's own totals rules. A month the app flags as
   * possibly incomplete (Story 6.5) does not count.
   */
  private async spentMoreThanCameIn(userId: string): Promise<boolean> {
    const today = todayInIST();
    const thisMonth = startOfMonth(today);
    let from = thisMonth;
    for (let i = 0; i < LOOKBACK_MONTHS; i++)
      from = startOfMonth(addDays(from, -1));
    const to = addDays(thisMonth, -1);

    const [rows, cats] = await Promise.all([
      this.prisma.transaction.groupBy({
        by: ['txnDate', 'direction', 'categoryId'],
        where: {
          ...liveScope(userId),
          txnDate: { gte: toDateOnly(from), lte: toDateOnly(to) },
        },
        _sum: { amountMinor: true },
      }),
      this.prisma.category.findMany({
        where: { userId },
        select: { id: true, type: true },
      }),
    ]);
    const typeOf = new Map(cats.map((c) => [c.id, c.type]));
    const byMonth = new Map<string, typeof rows>();
    for (const r of rows) {
      const m = startOfMonth(fromDateOnly(r.txnDate));
      byMonth.set(m, [...(byMonth.get(m) ?? []), r]);
    }
    for (const month of [...byMonth.keys()].sort()) {
      const t = summariseFlows(
        byMonth.get(month)!.map((r) => ({
          direction: r.direction,
          categoryId: r.categoryId,
          amountMinor: Number(r._sum.amountMinor ?? 0n),
        })),
        (id) => typeOf.get(id),
      );
      if (t.spendingMinor <= t.incomeMinor) continue;
      const c = await this.completeness.forPeriod(
        userId,
        'month',
        { from: month, to: endOfMonth(month) },
        today,
      );
      if (c.status !== 'may_be_incomplete') return true;
    }
    return false;
  }
}
