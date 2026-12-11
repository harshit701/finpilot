import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { liveScope } from '../../transactions/scope';
import {
  addDays,
  daysBetweenInclusive,
  fromDateOnly,
  periodRange,
  shiftPeriod,
  todayInIST,
  type Period,
} from '../../common/calendar';
import { entriesText } from '../../common/format';
import { CompletenessService } from '../../completeness/completeness.service';
import { ContentService } from '../content/content.service';
import {
  EducationService,
  type Prominence,
} from '../education/education.service';
import { AggregateReader } from './aggregates';
import {
  RULE_PRIORITY,
  type Candidate,
  type Evidence,
  type Rule,
  type RuleContext,
} from './types';
import { categoryShift } from './rules/category-shift';
import { loggedLow } from './rules/logged-low';
import { oneOff } from './rules/one-off';
import { surplusDirection } from './rules/surplus-direction';
import { weekday } from './rules/weekday';

/** At most this many observations are shown at once. This is not a feed. */
export const MAX_OBSERVATIONS = 2;

/** Every rule is independent and named; ranking uses RULE_PRIORITY, not a score. */
const RULES: Rule[] = [
  categoryShift,
  loggedLow,
  oneOff,
  surplusDirection,
  weekday,
];

export interface ObservationView {
  key: string;
  rule: string;
  contentKey: string;
  /** The wording version shown, so it is known which wording a person saw. */
  version: number;
  text: string;
  basedOn: string;
  /** Present only when the underlying data is known to be incomplete. */
  dataNote: string | null;
  evidence: Evidence;
  explain: { contentKey: string; title: string; prominence: Prominence } | null;
}

@Injectable()
export class ObservationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly content: ContentService,
    private readonly education: EducationService,
    private readonly completeness: CompletenessService,
  ) {}

  /**
   * Story 7.3. Runs every rule fresh against live data (so an edit or a
   * delete withdraws or recomputes an observation with nothing to invalidate),
   * drops what is dismissed, and returns the most useful one or two.
   */
  async list(userId: string, period: Period, anchor?: string) {
    const ctx = await this.buildContext(userId, period, anchor);

    const results = await Promise.all(RULES.map((rule) => rule(ctx)));
    const found = results.filter((c): c is Candidate => c !== null);
    if (found.length === 0) return { items: [] as ObservationView[] };

    const dismissed = await this.prisma.observationDismissal.findMany({
      where: { userId, observationKey: { in: found.map((c) => c.key) } },
      select: { observationKey: true },
    });
    const hidden = new Set(dismissed.map((d) => d.observationKey));

    const chosen = found
      .filter((c) => !hidden.has(c.key))
      .sort(
        (a, b) => RULE_PRIORITY.indexOf(a.rule) - RULE_PRIORITY.indexOf(b.rule),
      )
      .slice(0, MAX_OBSERVATIONS);
    if (chosen.length === 0) return { items: [] as ObservationView[] };

    const explain = await this.education.prominence(
      userId,
      chosen.map((c) => c.explainKey),
    );

    // Story 6.5 state: an observation drawn from data that may be incomplete
    // says so. The recorded-spending note is that signal itself, so it needs
    // no second note.
    const state = await this.completeness.forPeriod(
      userId,
      period,
      ctx.full,
      ctx.today,
    );
    const note =
      state.status === 'may_be_incomplete'
        ? await this.content.text('observation.data_note', {})
        : null;

    const items: ObservationView[] = [];
    for (const c of chosen) {
      const body = await this.content.resolve(c.contentKey, c.vars);
      const basis = await this.content.resolve('observation.based_on', {
        entriesText: entriesText(c.basedOn.count),
        scope: c.basedOn.scope,
        from: c.basedOn.from,
        to: c.basedOn.to,
        baseline: c.basedOn.baseline,
        unit: c.basedOn.unit,
      });
      // Content that cannot be shown is left out; a person never sees a gap.
      if (!body || !basis) continue;
      const e = explain.get(c.explainKey);
      items.push({
        key: c.key,
        rule: c.rule,
        contentKey: body.contentKey,
        version: body.version,
        text: body.paragraphs.join(' '),
        basedOn: basis.paragraphs.join(' '),
        dataNote: c.rule === 'logged_low' ? null : note,
        evidence: c.evidence,
        explain: e
          ? {
              contentKey: c.explainKey,
              title: e.title,
              prominence: e.prominence,
            }
          : null,
      });
    }
    return { items };
  }

  /** Hides one observation for this person. Idempotent. */
  async dismiss(userId: string, observationKey: string) {
    await this.prisma.observationDismissal.upsert({
      where: { userId_observationKey: { userId, observationKey } },
      create: { userId, observationKey },
      update: { dismissedAt: new Date() },
    });
  }

  private async buildContext(
    userId: string,
    period: Period,
    anchor?: string,
  ): Promise<RuleContext> {
    const today = todayInIST();
    // The future has no entries, so an anchor beyond today means "now".
    const effective = anchor && anchor < today ? anchor : today;
    const full = periodRange(period, effective);
    const inProgress = full.to >= today;
    const currentTo = inProgress ? today : full.to;
    const currentDays = daysBetweenInclusive(full.from, currentTo);

    const reader = new AggregateReader(this.prisma, userId);
    const [earliest, user, categories] = await Promise.all([
      this.prisma.transaction.aggregate({
        where: liveScope(userId),
        _min: { txnDate: true },
      }),
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { monthlyIncomeMinor: true, incomeRegularity: true },
      }),
      this.prisma.category.findMany({
        where: { userId },
        select: { id: true, name: true, defaultKey: true },
      }),
    ]);

    return {
      userId,
      period,
      today,
      current: {
        from: full.from,
        to: currentTo,
        days: currentDays,
        inProgress,
      },
      full: { from: full.from, to: full.to, days: full.days },
      earlier: (n: number) => {
        let anchorN = effective;
        for (let i = 0; i < n; i++) anchorN = shiftPeriod(period, anchorN, -1);
        const q = periodRange(period, anchorN);
        return { from: q.from, to: q.to };
      },
      previous: (n: number) => {
        let anchorN = effective;
        for (let i = 0; i < n; i++) anchorN = shiftPeriod(period, anchorN, -1);
        const q = periodRange(period, anchorN);
        if (!inProgress) return { from: q.from, to: q.to };
        // Same elapsed stretch of the earlier period, never past its end.
        const to = addDays(q.from, currentDays - 1);
        return { from: q.from, to: to < q.to ? to : q.to };
      },
      agg: reader,
      earliest: earliest._min.txnDate
        ? fromDateOnly(earliest._min.txnDate)
        : null,
      profile: {
        monthlyIncomeMinor: user?.monthlyIncomeMinor ?? null,
        incomeRegularity: user?.incomeRegularity ?? null,
      },
      categories: new Map(
        categories.map((c) => [
          c.id,
          { name: c.name, defaultKey: c.defaultKey },
        ]),
      ),
    };
  }
}
