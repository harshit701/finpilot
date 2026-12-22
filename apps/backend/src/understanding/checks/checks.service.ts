import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { liveScope } from '../../transactions/scope';
import { summariseFlows } from '../../transactions/totals';
import {
  fromDateOnly,
  periodRange,
  shiftPeriod,
  toDateOnly,
  todayInIST,
} from '../../common/calendar';
import { formatMonthYear, formatRupees } from '../../common/format';
import { ContentService } from '../content/content.service';
import type { TemplateVars } from '../content/template';
import { CHECKS, CHECK_BY_KEY, type CheckDefinition } from './checks-catalog';
import { dueOn, nextInterval, type Interval } from './schedule';

interface Figures {
  month: string;
  incomeMinor: number;
  spentMinor: number;
}

export interface AskedQuestion {
  questionKey: string;
  lessonKey: string;
  version: number;
  text: string;
  options: { id: string; text: string }[];
}

/**
 * Story 12.8. Optional and skippable; nothing here ever produces a score,
 * mark or streak (R7). Answers are kept per person only to schedule the
 * next review.
 */
@Injectable()
export class ChecksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly content: ContentService,
  ) {}

  /** Last completed month's money in and money spent, by the dashboard's rules. */
  async figures(userId: string): Promise<Figures | null> {
    const today = todayInIST();
    const range = periodRange('month', shiftPeriod('month', today, -1));
    const [groups, cats] = await Promise.all([
      this.prisma.transaction.groupBy({
        by: ['direction', 'categoryId'],
        where: {
          ...liveScope(userId),
          txnDate: { gte: toDateOnly(range.from), lte: toDateOnly(range.to) },
        },
        _sum: { amountMinor: true },
      }),
      this.prisma.category.findMany({
        where: { userId },
        select: { id: true, type: true },
      }),
    ]);
    const typeOf = new Map(cats.map((c) => [c.id, c.type]));
    const t = summariseFlows(
      groups.map((g) => ({
        direction: g.direction,
        categoryId: g.categoryId,
        amountMinor: Number(g._sum.amountMinor ?? 0n),
      })),
      (id) => typeOf.get(id),
    );
    return {
      month: range.from,
      incomeMinor: t.incomeMinor,
      spentMinor: t.spendingMinor,
    };
  }

  /** The options of a figure question, or null when they would not be distinct. */
  private figureOptions(def: CheckDefinition, f: Figures | null) {
    if (!f || f.incomeMinor <= 0 || f.spentMinor <= 0) return null;
    const values = {
      difference: f.incomeMinor - f.spentMinor,
      sum: f.incomeMinor + f.spentMinor,
      spent: f.spentMinor,
    };
    if (new Set(Object.values(values)).size < 3) return null;
    return def.options.map((o) => ({
      id: o.id,
      text: formatRupees(values[o.figure!]),
    }));
  }

  private async render(
    def: CheckDefinition,
    f: Figures | null,
  ): Promise<AskedQuestion | null> {
    const options = def.usesFigures
      ? this.figureOptions(def, f)
      : def.options.map((o) => ({ id: o.id, text: o.text! }));
    if (!options) return null;
    const vars: TemplateVars = f
      ? {
          refMonth: formatMonthYear(f.month),
          refIncome: f.incomeMinor,
          refExpense: f.spentMinor,
        }
      : {};
    const resolved = await this.content.resolve(def.key, vars);
    if (!resolved) return null;
    return {
      questionKey: def.key,
      lessonKey: def.lessonKey,
      version: resolved.version,
      text: resolved.paragraphs.join(' '),
      options,
    };
  }

  private async latest(userId: string) {
    const rows = await this.prisma.checkAnswer.findMany({
      where: { userId },
      orderBy: { answeredAt: 'desc' },
    });
    const out = new Map<string, (typeof rows)[number]>();
    for (const r of rows)
      if (!out.has(r.questionKey)) out.set(r.questionKey, r);
    return out;
  }

  /** First-time questions for a lesson the person has been shown. */
  async forLesson(userId: string, lessonKey: string) {
    const shown = await this.prisma.educationDelivery.findUnique({
      where: { userId_contentKey: { userId, contentKey: lessonKey } },
    });
    if (!shown) return { questions: [] };
    const latest = await this.latest(userId);
    const defs = CHECKS.filter(
      (c) => c.lessonKey === lessonKey && !latest.has(c.key),
    );
    const f = defs.some((d) => d.usesFigures)
      ? await this.figures(userId)
      : null;
    const questions = (
      await Promise.all(defs.map((d) => this.render(d, f)))
    ).filter((q): q is AskedQuestion => q !== null);
    return { questions };
  }

  /** Questions whose review date has come. */
  async due(userId: string) {
    const today = todayInIST();
    const latest = await this.latest(userId);
    const defs = CHECKS.filter((c) => {
      const row = latest.get(c.key);
      return row && fromDateOnly(row.nextDueOn) <= today;
    });
    const f = defs.some((d) => d.usesFigures)
      ? await this.figures(userId)
      : null;
    const questions = (
      await Promise.all(defs.map((d) => this.render(d, f)))
    ).filter((q): q is AskedQuestion => q !== null);
    return { questions };
  }

  async answer(userId: string, questionKey: string, choice: string) {
    const def = CHECK_BY_KEY.get(questionKey);
    if (!def) throw new NotFoundException('That question does not exist.');
    const today = todayInIST();
    const latest = (await this.latest(userId)).get(questionKey) ?? null;
    if (latest) {
      if (fromDateOnly(latest.nextDueOn) > today) {
        throw new ConflictException('That question comes back later.');
      }
    } else {
      const shown = await this.prisma.educationDelivery.findUnique({
        where: {
          userId_contentKey: { userId, contentKey: def.lessonKey },
        },
      });
      if (!shown) throw new NotFoundException('That question does not exist.');
    }
    const asked = await this.render(
      def,
      def.usesFigures ? await this.figures(userId) : null,
    );
    if (!asked) throw new NotFoundException('That question does not exist.');
    if (!asked.options.some((o) => o.id === choice)) {
      throw new NotFoundException('That answer is not one of the options.');
    }

    const correct = choice === def.correct;
    const interval = nextInterval(
      (latest?.interval as Interval | undefined) ?? null,
      correct,
    );
    const next = dueOn(today, interval);
    await this.prisma.checkAnswer.create({
      data: {
        userId,
        questionKey,
        questionVersion: asked.version,
        choice,
        correct,
        interval,
        nextDueOn: toDateOnly(next),
      },
    });
    return {
      correct,
      answer: asked.options.find((o) => o.id === def.correct)!,
      nextDueOn: next,
    };
  }
}
