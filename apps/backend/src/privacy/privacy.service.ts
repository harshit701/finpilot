import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { fromDateOnly } from '../common/calendar';
import { liveScope } from '../transactions/scope';
import { CONSENT, CONSENT_VERSION } from './consent.content';
import { csvRows, paiseToRupeeText } from './csv';

/** What a person must type to confirm that their account should be erased. */
export const DELETE_CONFIRMATION = 'DELETE';

const isoOrNull = (d: Date | null) => (d ? d.toISOString() : null);
const dateOrNull = (d: Date | null) => (d ? fromDateOnly(d) : null);
const numOrNull = (n: bigint | null) => (n === null ? null : Number(n));

@Injectable()
export class PrivacyService {
  private readonly logger = new Logger(PrivacyService.name);

  constructor(private readonly prisma: PrismaService) {}

  // ---- Story 1.9: consent --------------------------------------------------

  async consentStatus(userId: string) {
    const record = await this.prisma.consentRecord.findUnique({
      where: { userId_version: { userId, version: CONSENT_VERSION } },
    });
    return {
      current: CONSENT,
      accepted: record
        ? { version: record.version, acceptedAt: record.acceptedAt }
        : null,
      // Asked again whenever the wording (and so its version) changes.
      needsConsent: !record,
    };
  }

  async acceptConsent(userId: string, version: string) {
    if (version !== CONSENT_VERSION) {
      throw new BadRequestException(
        'version: the wording has changed since this page was loaded, so please read it again',
      );
    }
    // Accepting twice is not an error and keeps the first date.
    await this.prisma.consentRecord.upsert({
      where: { userId_version: { userId, version } },
      create: { userId, version },
      update: {},
    });
    return this.consentStatus(userId);
  }

  // ---- Story 1.11: export --------------------------------------------------

  /** Everything stored about one person, read through the same per-user scope as the rest of the app. */
  async collect(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      omit: { passwordHash: true },
    });
    if (!user || user.isDeleted) throw new NotFoundException();

    const [
      categories,
      transactions,
      declaration,
      obligations,
      goals,
      imports,
      consents,
      deliveries,
      dismissals,
      merchantMemories,
      lessonMoments,
      lessonFeedback,
      checkAnswers,
    ] = await Promise.all([
      this.prisma.category.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.transaction.findMany({
        where: liveScope(userId),
        orderBy: [{ txnDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.declaration.findUnique({ where: { userId } }),
      this.prisma.declaredObligation.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.goal.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.import.findMany({
        where: { userId },
        orderBy: { uploadedAt: 'asc' },
      }),
      this.prisma.consentRecord.findMany({
        where: { userId },
        orderBy: { acceptedAt: 'asc' },
      }),
      this.prisma.educationDelivery.findMany({ where: { userId } }),
      this.prisma.observationDismissal.findMany({ where: { userId } }),
      this.prisma.merchantMemory.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.lessonMoment.findMany({
        where: { userId },
        orderBy: { shownAt: 'asc' },
      }),
      this.prisma.lessonFeedback.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.checkAnswer.findMany({
        where: { userId },
        orderBy: { answeredAt: 'asc' },
      }),
    ]);

    return {
      user,
      categories,
      transactions,
      declaration,
      obligations,
      goals,
      imports,
      consents,
      deliveries,
      dismissals,
      merchantMemories,
      lessonMoments,
      lessonFeedback,
      checkAnswers,
    };
  }

  async exportJson(userId: string) {
    const d = await this.collect(userId);
    const nameOf = new Map(d.categories.map((c) => [c.id, c.name]));
    const typeOf = new Map(d.categories.map((c) => [c.id, c.type]));

    return {
      exportedAt: new Date().toISOString(),
      note: 'All money amounts are integers in paise (amountMinor). Dates are calendar dates, YYYY-MM-DD.',
      profile: {
        email: d.user.email,
        firstName: d.user.firstName,
        lastName: d.user.lastName,
        monthlyIncomeMinor: d.user.monthlyIncomeMinor,
        incomeRegularity: d.user.incomeRegularity,
        dependants: d.user.dependants,
        isEmailVerified: d.user.isEmailVerified,
        createdAt: d.user.createdAt.toISOString(),
      },
      consents: d.consents.map((c) => ({
        version: c.version,
        acceptedAt: c.acceptedAt.toISOString(),
      })),
      categories: d.categories.map((c) => ({
        name: c.name,
        type: c.type,
        icon: c.icon,
        colour: c.colour,
        createdAt: c.createdAt.toISOString(),
      })),
      transactions: d.transactions.map((t) => ({
        date: fromDateOnly(t.txnDate),
        direction: t.direction,
        amountMinor: Number(t.amountMinor),
        category: t.categoryId ? (nameOf.get(t.categoryId) ?? null) : null,
        // Money in and out are by direction; this says what the category is for.
        categoryType: t.categoryId ? (typeOf.get(t.categoryId) ?? null) : null,
        note: t.note,
        imported: t.importId !== null,
        createdAt: t.createdAt.toISOString(),
      })),
      declaration: d.declaration
        ? {
            healthCover: d.declaration.healthCover,
            healthCoverAt: isoOrNull(d.declaration.healthCoverAt),
            termCover: d.declaration.termCover,
            termCoverAt: isoOrNull(d.declaration.termCoverAt),
            savedMinor: numOrNull(d.declaration.savedMinor),
            savedAt: isoOrNull(d.declaration.savedAt),
            obligationsAt: isoOrNull(d.declaration.obligationsAt),
          }
        : null,
      obligations: d.obligations.map((o) => ({
        name: o.name,
        amountMinor: Number(o.amountMinor),
        confirmedAt: o.confirmedAt.toISOString(),
      })),
      goals: d.goals.map((g) => ({
        name: g.name,
        targetAmountMinor: Number(g.targetAmountMinor),
        savedAmountMinor: Number(g.savedAmountMinor),
        targetDate: dateOrNull(g.targetDate),
        note: g.note,
        status: g.status,
        createdAt: g.createdAt.toISOString(),
        closedAt: isoOrNull(g.closedAt),
      })),
      imports: d.imports.map((i) => ({
        fileName: i.fileName,
        status: i.status,
        rowCount: i.rowCount,
        dateRangeStart: dateOrNull(i.dateRangeStart),
        dateRangeEnd: dateOrNull(i.dateRangeEnd),
        uploadedAt: i.uploadedAt.toISOString(),
        committedAt: isoOrNull(i.committedAt),
        reversedAt: isoOrNull(i.reversedAt),
      })),
      educationRead: d.deliveries.map((e) => ({
        contentKey: e.contentKey,
        contentVersion: e.contentVersion,
        firstShownAt: e.firstShownAt.toISOString(),
        lastShownAt: e.lastShownAt.toISOString(),
        dismissedAt: isoOrNull(e.dismissedAt),
      })),
      hiddenObservations: d.dismissals.map((o) => ({
        observationKey: o.observationKey,
        dismissedAt: o.dismissedAt.toISOString(),
      })),
      // Story 12.1: how this person files each merchant.
      merchantMemory: d.merchantMemories.map((m) => ({
        merchantKey: m.merchantKey,
        direction: m.direction,
        category: nameOf.get(m.categoryId) ?? null,
        confirmations: m.confirmations,
        updatedAt: m.updatedAt.toISOString(),
      })),
      // Story 12.7: lessons shown at a moment, and which ones helped.
      lessonsShown: d.lessonMoments.map((l) => ({
        contentKey: l.contentKey,
        contentVersion: l.contentVersion,
        trigger: l.trigger,
        shownAt: l.shownAt.toISOString(),
      })),
      lessonsHelped: d.lessonFeedback.map((l) => ({
        contentKey: l.contentKey,
        contentVersion: l.contentVersion,
        helped: l.helped,
        createdAt: l.createdAt.toISOString(),
      })),
      // Story 12.8: answers to the optional questions, for review timing.
      checkAnswers: d.checkAnswers.map((c) => ({
        questionKey: c.questionKey,
        questionVersion: c.questionVersion,
        choice: c.choice,
        correct: c.correct,
        answeredAt: c.answeredAt.toISOString(),
        nextDueOn: fromDateOnly(c.nextDueOn),
      })),
    };
  }

  /** The entries as a spreadsheet: the one part of the data that is naturally a table. */
  async exportCsv(userId: string) {
    const d = await this.collect(userId);
    const nameOf = new Map(d.categories.map((c) => [c.id, c.name]));
    const typeOf = new Map(d.categories.map((c) => [c.id, c.type]));
    return csvRows([
      [
        'Date',
        'Direction',
        'Amount (₹)',
        'Amount (paise)',
        'Category',
        'Category type',
        'Note',
        'Imported',
      ],
      ...d.transactions.map((t) => [
        fromDateOnly(t.txnDate),
        t.direction === 'INCOME' ? 'Money in' : 'Money out',
        paiseToRupeeText(Number(t.amountMinor)),
        Number(t.amountMinor),
        t.categoryId ? (nameOf.get(t.categoryId) ?? '') : '',
        t.categoryId ? (typeOf.get(t.categoryId) ?? '') : '',
        t.note ?? '',
        t.importId ? 'Yes' : 'No',
      ]),
    ]);
  }

  // ---- Story 1.10: account deletion ---------------------------------------

  /**
   * Erases the account and everything attached to it, in one transaction:
   * either all of it goes or none does. Rows are removed child-first because
   * most foreign keys here do not cascade, and the deletion is by the
   * caller's own id only, so nothing belonging to anyone else can be touched.
   */
  async deleteAccount(userId: string, confirmation: string) {
    if (confirmation !== DELETE_CONFIRMATION) {
      throw new BadRequestException(
        `confirmation: type ${DELETE_CONFIRMATION} to confirm`,
      );
    }
    const where = { userId };
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!user) throw new NotFoundException();

    await this.prisma.$transaction([
      this.prisma.merchantMemory.deleteMany({ where }),
      this.prisma.lessonMoment.deleteMany({ where }),
      this.prisma.lessonFeedback.deleteMany({ where }),
      this.prisma.checkAnswer.deleteMany({ where }),
      this.prisma.transaction.deleteMany({ where }),
      this.prisma.importRow.deleteMany({ where }),
      this.prisma.import.deleteMany({ where }),
      this.prisma.duplicateDecision.deleteMany({ where }),
      this.prisma.savedMapping.deleteMany({ where }),
      this.prisma.category.deleteMany({ where }),
      this.prisma.goal.deleteMany({ where }),
      this.prisma.declaredObligation.deleteMany({ where }),
      this.prisma.declaration.deleteMany({ where }),
      this.prisma.completenessDismissal.deleteMany({ where }),
      this.prisma.educationDelivery.deleteMany({ where }),
      this.prisma.observationDismissal.deleteMany({ where }),
      this.prisma.consentRecord.deleteMany({ where }),
      this.prisma.authToken.deleteMany({ where }),
      this.prisma.session.deleteMany({ where }),
      this.prisma.user.delete({ where: { id: userId } }),
    ] satisfies Prisma.PrismaPromise<unknown>[]);

    // The id only: no email, no figures.
    this.logger.log({ event: 'account_deleted', userId });
    return { deleted: true as const };
  }
}
