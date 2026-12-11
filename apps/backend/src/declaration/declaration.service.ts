import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { Prisma } from '../generated/prisma/client';
import { todayInIST } from '../common/calendar';
import {
  ConfirmFactsDto,
  CreateObligationDto,
  MAX_OBLIGATIONS,
  UpdateDeclarationDto,
  UpdateObligationDto,
  type CoverValue,
} from './dto/declaration.dto';
import { isAged, type DeclaredFact } from './staleness';

export interface FactView<T> {
  /** null means unanswered, which is never the same as any answer. */
  value: T | null;
  answeredAt: string | null;
  /** Older than its interval: still used, but may have changed. */
  aged: boolean;
}

export interface ObligationView {
  id: string;
  name: string;
  amountMinor: number;
  confirmedAt: string;
  aged: boolean;
}

export interface DeclarationView {
  healthCover: FactView<CoverValue>;
  termCover: FactView<CoverValue>;
  /** Integer paise; 0 is a stated fact. */
  savedMinor: FactView<number>;
  obligations: {
    /** True once answered, including "none". */
    answered: boolean;
    answeredAt: string | null;
    /** Sum of the listed items in paise; null while unanswered. */
    totalMinor: number | null;
    aged: boolean;
    items: ObligationView[];
  };
  /** Passive flag: facts older than their interval, and whether to mention it. */
  staleness: {
    agedFacts: DeclaredFact[];
    dismissed: boolean;
    showPrompt: boolean;
  };
  /** Whether the person has said "not now" to the offer, and whether any fact exists. */
  offer: { dismissed: boolean; anyAnswered: boolean };
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

@Injectable()
export class DeclarationService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The declared facts for one user. Other modules (Epic 7 education, Epic 8
   * goals) inject this service and read `aged` to phrase themselves as
   * "may have changed" rather than asserting an old fact as current.
   */
  async get(userId: string, today = todayInIST()): Promise<DeclarationView> {
    const [row, items] = await Promise.all([
      this.prisma.declaration.findUnique({ where: { userId } }),
      this.prisma.declaredObligation.findMany({
        where: { userId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    ]);

    const fact = <T>(
      key: DeclaredFact,
      value: T | null | undefined,
      at: Date | null | undefined,
    ): FactView<T> => ({
      value: value ?? null,
      answeredAt: value == null ? null : iso(at ?? null),
      aged: value == null ? false : isAged(key, at ?? null, today),
    });

    const health = fact<CoverValue>(
      'healthCover',
      row?.healthCover,
      row?.healthCoverAt,
    );
    const term = fact<CoverValue>(
      'termCover',
      row?.termCover,
      row?.termCoverAt,
    );
    const saved = fact<number>(
      'savedMinor',
      row?.savedMinor == null ? null : Number(row.savedMinor),
      row?.savedAt,
    );

    const obligationItems: ObligationView[] = items.map((i) => ({
      id: i.id,
      name: i.name,
      amountMinor: Number(i.amountMinor),
      confirmedAt: i.confirmedAt.toISOString(),
      aged: isAged('obligations', i.confirmedAt, today),
    }));
    const answered = !!row?.obligationsAt;
    const obligationsAged = answered
      ? obligationItems.length > 0
        ? obligationItems.some((i) => i.aged)
        : isAged('obligations', row?.obligationsAt ?? null, today)
      : false;

    const agedFacts: DeclaredFact[] = [];
    if (health.aged) agedFacts.push('healthCover');
    if (term.aged) agedFacts.push('termCover');
    if (saved.aged) agedFacts.push('savedMinor');
    if (obligationsAged) agedFacts.push('obligations');

    const dismissed = !!row?.staleDismissedAt;

    return {
      healthCover: health,
      termCover: term,
      savedMinor: saved,
      obligations: {
        answered,
        answeredAt: iso(row?.obligationsAt ?? null),
        totalMinor: answered
          ? obligationItems.reduce((a, i) => a + i.amountMinor, 0)
          : null,
        aged: obligationsAged,
        items: obligationItems,
      },
      staleness: {
        agedFacts,
        dismissed,
        showPrompt: agedFacts.length > 0 && !dismissed,
      },
      offer: {
        dismissed: !!row?.offerDismissedAt,
        anyAnswered:
          health.value !== null ||
          term.value !== null ||
          saved.value !== null ||
          answered,
      },
    };
  }

  async update(userId: string, dto: UpdateDeclarationDto) {
    const now = new Date();
    const data: Prisma.DeclarationUncheckedUpdateInput = {};
    let touched = false;

    if (dto.healthCover !== undefined) {
      data.healthCover = dto.healthCover;
      data.healthCoverAt = dto.healthCover === null ? null : now;
      touched = true;
    }
    if (dto.termCover !== undefined) {
      data.termCover = dto.termCover;
      data.termCoverAt = dto.termCover === null ? null : now;
      touched = true;
    }
    if (dto.savedMinor !== undefined) {
      data.savedMinor = dto.savedMinor === null ? null : BigInt(dto.savedMinor);
      data.savedAt = dto.savedMinor === null ? null : now;
      touched = true;
    }

    await this.prisma.$transaction(async (tx) => {
      if (dto.obligationsNone === true) {
        const count = await tx.declaredObligation.count({ where: { userId } });
        if (count > 0) {
          throw new BadRequestException(
            'Payments are already listed. Remove them first to record that there are none.',
          );
        }
        data.obligationsAt = now;
        touched = true;
      } else if (dto.obligationsNone === null) {
        await tx.declaredObligation.deleteMany({ where: { userId } });
        data.obligationsAt = null;
        touched = true;
      }

      // Changing anything yourself lifts an earlier "don't mention it".
      if (touched) data.staleDismissedAt = null;

      await tx.declaration.upsert({
        where: { userId },
        create: { ...(data as Prisma.DeclarationUncheckedCreateInput), userId },
        update: data,
      });
    });

    return this.get(userId);
  }

  /** Confirming without editing refreshes the timestamp (Story 4.3). */
  async confirm(userId: string, dto: ConfirmFactsDto) {
    const now = new Date();
    const row = await this.prisma.declaration.findUnique({ where: { userId } });
    if (!row) return this.get(userId);

    const data: Prisma.DeclarationUncheckedUpdateInput = {
      staleDismissedAt: null,
    };
    // Only a fact that has an answer can be confirmed.
    if (dto.facts.includes('healthCover') && row.healthCover)
      data.healthCoverAt = now;
    if (dto.facts.includes('termCover') && row.termCover)
      data.termCoverAt = now;
    if (dto.facts.includes('savedMinor') && row.savedMinor !== null)
      data.savedAt = now;

    await this.prisma.$transaction(async (tx) => {
      if (dto.facts.includes('obligations') && row.obligationsAt) {
        data.obligationsAt = now;
        await tx.declaredObligation.updateMany({
          where: { userId },
          data: { confirmedAt: now },
        });
      }
      await tx.declaration.update({ where: { userId }, data });
    });
    return this.get(userId);
  }

  /** Hide the "may have changed" note for good, until the person changes something. */
  async dismissStaleness(userId: string) {
    await this.prisma.declaration.upsert({
      where: { userId },
      create: { userId, staleDismissedAt: new Date() },
      update: { staleDismissedAt: new Date() },
    });
    return this.get(userId);
  }

  /** "Not now" on the offer to answer questions; Settings keeps the way back. */
  async dismissOffer(userId: string) {
    await this.prisma.declaration.upsert({
      where: { userId },
      create: { userId, offerDismissedAt: new Date() },
      update: { offerDismissedAt: new Date() },
    });
    return this.get(userId);
  }

  async addObligation(userId: string, dto: CreateObligationDto) {
    await this.prisma.$transaction(async (tx) => {
      const count = await tx.declaredObligation.count({ where: { userId } });
      if (count >= MAX_OBLIGATIONS) {
        throw new BadRequestException(
          `A list can hold up to ${MAX_OBLIGATIONS} payments.`,
        );
      }
      const now = new Date();
      const row = await tx.declaration.findUnique({ where: { userId } });
      await tx.declaration.upsert({
        where: { userId },
        create: { userId, obligationsAt: now },
        update: {
          obligationsAt: row?.obligationsAt ?? now,
          staleDismissedAt: null,
        },
      });
      await tx.declaredObligation.create({
        data: {
          userId,
          name: dto.name,
          amountMinor: BigInt(dto.amountMinor),
          confirmedAt: now,
        },
      });
    });
    return this.get(userId);
  }

  async updateObligation(userId: string, id: string, dto: UpdateObligationDto) {
    const data: Prisma.DeclaredObligationUncheckedUpdateManyInput = {
      confirmedAt: new Date(),
    };
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.amountMinor !== undefined)
      data.amountMinor = BigInt(dto.amountMinor);

    // Scoped by owner in the query itself; another user's id is simply not found.
    const res = await this.prisma.declaredObligation.updateMany({
      where: { id, userId },
      data,
    });
    if (res.count === 0) throw new NotFoundException('Payment not found.');
    await this.prisma.declaration.update({
      where: { userId },
      data: { staleDismissedAt: null },
    });
    return this.get(userId);
  }

  async removeObligation(userId: string, id: string) {
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.declaredObligation.deleteMany({
        where: { id, userId },
      });
      if (res.count === 0) throw new NotFoundException('Payment not found.');
      const left = await tx.declaredObligation.count({ where: { userId } });
      // Removing the last item clears the answer back to unanswered.
      await tx.declaration.update({
        where: { userId },
        data: {
          staleDismissedAt: null,
          ...(left === 0 ? { obligationsAt: null } : {}),
        },
      });
    });
    return this.get(userId);
  }
}
