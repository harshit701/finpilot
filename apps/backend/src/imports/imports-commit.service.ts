import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { FeaturesService } from '../features/features.service';
import { MerchantsService } from '../merchants/merchants.service';
import { merchantKey } from '../merchants/merchant-key';
import { Prisma } from '../generated/prisma/client';
import type { Import } from '../generated/prisma/client';
import { fromDateOnly } from '../common/calendar';
import { summariseFlows } from '../transactions/totals';
import { UserFacingException } from '../common/error-envelope';
import { liveScope } from '../transactions/scope';
import { ImportRowsService } from './imports-rows.service';
import { RowsQueryDto } from './dto/rows.dto';
import { judge } from './parsing/validate';

const TO_ADD = ['READY', 'CONFIRMED_NOT_DUPLICATE'] as const;
const INSERT_CHUNK = 1000;

/** The same terms before and after: what will be added, and what will not. */
export interface ImportSummary {
  total: number;
  toImport: number;
  skippedDuplicates: number;
  excluded: number;
  needsAttention: number;
  uncategorised: number;
  moneyInMinor: number;
  moneyOutMinor: number;
  dateFrom: string | null;
  dateTo: string | null;
}

export interface CommitResult extends ImportSummary {
  imported: number;
}

@Injectable()
export class ImportsCommitService {
  private readonly log = new Logger(ImportsCommitService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly rows: ImportRowsService,
    private readonly features: FeaturesService,
    private readonly merchants: MerchantsService,
  ) {}

  private async owned(userId: string, id: string): Promise<Import> {
    const row = await this.prisma.import.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundException('Import not found.');
    return row;
  }

  private async summarise(
    db: Prisma.TransactionClient | PrismaService,
    imp: Import,
  ): Promise<ImportSummary> {
    const base = { importId: imp.id, userId: imp.userId };
    const cats = await db.category.findMany({
      where: { userId: imp.userId },
      select: { id: true, type: true },
    });
    const [byStatus, byDirection, uncategorised, range] = await Promise.all([
      db.importRow.groupBy({
        by: ['rowStatus'],
        where: base,
        _count: { _all: true },
      }),
      db.importRow.groupBy({
        by: ['parsedDirection', 'parsedCategoryId'],
        where: { ...base, rowStatus: { in: [...TO_ADD] } },
        _sum: { parsedAmountMinor: true },
        _count: { _all: true },
      }),
      db.importRow.count({
        where: {
          ...base,
          rowStatus: { in: [...TO_ADD] },
          OR: [
            { parsedCategoryId: null },
            { parsedCategoryId: { notIn: cats.map((c) => c.id) } },
          ],
        },
      }),
      db.importRow.aggregate({
        where: { ...base, rowStatus: { in: [...TO_ADD] } },
        _min: { parsedDate: true },
        _max: { parsedDate: true },
      }),
    ]);
    const n = (s: string) =>
      byStatus.find((x) => x.rowStatus === s)?._count._all ?? 0;
    // Money in and out follow the category type, as everywhere else (Story 10.2).
    const typeOf = new Map(cats.map((c) => [c.id, c.type]));
    const flows = summariseFlows(
      byDirection.flatMap((x) =>
        x.parsedDirection
          ? [
              {
                direction: x.parsedDirection,
                categoryId: x.parsedCategoryId,
                amountMinor: Number(x._sum.parsedAmountMinor ?? 0n),
              },
            ]
          : [],
      ),
      (id) => typeOf.get(id),
    );
    return {
      total: byStatus.reduce((a, x) => a + x._count._all, 0),
      toImport: n('READY') + n('CONFIRMED_NOT_DUPLICATE'),
      skippedDuplicates: n('SUSPECTED_DUPLICATE'),
      excluded: n('EXCLUDED'),
      needsAttention: n('NEEDS_ATTENTION') + n('UNUSABLE'),
      uncategorised,
      moneyInMinor: flows.incomeMinor,
      moneyOutMinor: flows.spendingMinor,
      dateFrom: range._min.parsedDate
        ? fromDateOnly(range._min.parsedDate)
        : null,
      dateTo: range._max.parsedDate
        ? fromDateOnly(range._max.parsedDate)
        : null,
    };
  }

  /** The summary, and the full list of rows that will be added. */
  async preview(userId: string, id: string, q: RowsQueryDto) {
    const imp = await this.owned(userId, id);
    if (imp.status === 'UPLOADED') {
      throw new BadRequestException(
        'Confirm how the columns are matched before previewing.',
      );
    }
    if (imp.status === 'MAPPED') {
      await this.prisma.import.updateMany({
        where: { id, userId, status: 'MAPPED' },
        data: { status: 'PREVIEWED' },
      });
    }
    const [summary, list] = await Promise.all([
      this.summarise(this.prisma, imp),
      this.rows.list(userId, id, { ...q, view: q.view ?? 'import' }),
    ]);
    return { status: imp.status, summary, rows: list };
  }

  /**
   * Adds every row that is ready, in one database transaction: every row
   * lands or none does. The status change is the claim that makes two
   * simultaneous commits produce one result: the second waits, then finds
   * the import already committed.
   */
  async commit(userId: string, id: string): Promise<CommitResult> {
    const imp = await this.owned(userId, id);
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const claimed = await tx.import.updateMany({
            where: { id, userId, status: { in: ['MAPPED', 'PREVIEWED'] } },
            data: { status: 'COMMITTED', committedAt: new Date() },
          });
          if (claimed.count === 0) {
            const now = await tx.import.findFirst({ where: { id, userId } });
            if (now?.status === 'UPLOADED') {
              throw new BadRequestException(
                'Confirm how the columns are matched before adding.',
              );
            }
            throw new ConflictException(
              now?.status === 'REVERSED'
                ? 'This import was already added and then undone, so it cannot be added again.'
                : 'This import has already been added.',
            );
          }

          const summary = await this.summarise(tx, imp);
          const staged = await tx.importRow.findMany({
            where: {
              importId: id,
              userId,
              rowStatus: { in: [...TO_ADD] },
            },
            orderBy: { position: 'asc' },
          });
          const cats = new Set(
            (
              await tx.category.findMany({
                where: { userId },
                select: { id: true },
              })
            ).map((c) => c.id),
          );

          const memoryOn = this.features.enabled('merchantMemory');
          const data: Prisma.TransactionCreateManyInput[] = staged.map((r) => {
            // Each row is held to the manual-entry rules once more: a row that
            // no longer passes stops the whole commit.
            const v = judge({
              date: r.parsedDate ? fromDateOnly(r.parsedDate) : null,
              amountMinor:
                r.parsedAmountMinor === null
                  ? null
                  : Number(r.parsedAmountMinor),
              direction: r.parsedDirection,
              description: r.parsedDescription,
            });
            if (v.status !== 'READY' || !r.parsedDirection) {
              throw new BadRequestException(
                `Row ${r.position} no longer meets the rules for an entry, so nothing was added.`,
              );
            }
            return {
              // The staged row's id becomes the entry's id: the link between
              // them is exact, and a retry cannot create a second copy.
              id: r.id,
              userId,
              importId: id,
              direction: r.parsedDirection,
              amountMinor: r.parsedAmountMinor!,
              txnDate: r.parsedDate!,
              note: r.parsedDescription,
              categoryId:
                r.parsedCategoryId && cats.has(r.parsedCategoryId)
                  ? r.parsedCategoryId
                  : null,
              ...(memoryOn
                ? {
                    merchantKey: merchantKey(r.parsedDescription),
                    // Every category in an import was set or accepted by the
                    // person in the review (Story 5.6).
                    categorySource:
                      r.parsedCategoryId && cats.has(r.parsedCategoryId)
                        ? ('USER' as const)
                        : null,
                  }
                : {}),
            };
          });

          for (let i = 0; i < data.length; i += INSERT_CHUNK) {
            await tx.transaction.createMany({
              data: data.slice(i, i + INSERT_CHUNK),
            });
          }
          if (memoryOn) await this.learnFromCommit(tx, userId, data);
          await tx.$executeRaw`
            UPDATE "import_rows" SET "transaction_id" = "id"
            WHERE "import_id" = ${id} AND "user_id" = ${userId}
              AND "row_status" IN ('READY', 'CONFIRMED_NOT_DUPLICATE')`;

          const result: CommitResult = { ...summary, imported: data.length };
          await tx.import.update({
            where: { id },
            data: {
              result: result as unknown as Prisma.InputJsonValue,
              dateRangeStart: staged.length
                ? staged.reduce(
                    (a, r) => (r.parsedDate! < a ? r.parsedDate! : a),
                    staged[0].parsedDate!,
                  )
                : null,
              dateRangeEnd: staged.length
                ? staged.reduce(
                    (a, r) => (r.parsedDate! > a ? r.parsedDate! : a),
                    staged[0].parsedDate!,
                  )
                : null,
            },
          });
          if (data.length > 0) {
            await tx.user.update({
              where: { id: userId },
              data: { lastTransactionAt: new Date() },
              select: { id: true },
            });
          }
          return result;
        },
        { timeout: 120_000, maxWait: 10_000 },
      );
    } catch (err) {
      if (err instanceof HttpException) throw err;
      // Nothing is kept from a failed commit, and nothing internal is shown.
      this.log.error(`Commit of import ${id} was rolled back`, err);
      throw new UserFacingException(
        'Nothing was added because the import could not be completed. Your entries are unchanged, so you can try again.',
      );
    }
  }

  /**
   * Story 12.1: the categories the person settled on in the review teach
   * merchant memory, one choice per merchant (the most used in this file).
   * A merchant already remembered differently keeps its memory.
   */
  private async learnFromCommit(
    tx: Prisma.TransactionClient,
    userId: string,
    data: Prisma.TransactionCreateManyInput[],
  ) {
    const tally = new Map<string, Map<string, number>>();
    for (const d of data) {
      if (!d.merchantKey || !d.categoryId) continue;
      const k = `${d.direction}|${d.merchantKey}`;
      const m = tally.get(k) ?? new Map<string, number>();
      m.set(d.categoryId, (m.get(d.categoryId) ?? 0) + 1);
      tally.set(k, m);
    }
    for (const [k, m] of tally) {
      const [direction, key] = k.split(/\|(.*)/s) as [
        'EXPENSE' | 'INCOME',
        string,
      ];
      const best = [...m.entries()].sort(
        (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
      )[0][0];
      await this.merchants.learn(tx, userId, key, direction, best);
    }
  }

  // ----------------------------------------------------------------- reversal

  private async editedList(userId: string, importId: string) {
    const rows = await this.prisma.transaction.findMany({
      where: { ...liveScope(userId), importId, editedSinceImport: true },
      orderBy: [{ txnDate: 'asc' }, { id: 'asc' }],
      take: 50,
      select: { id: true, txnDate: true, amountMinor: true, note: true },
    });
    return rows.map((t) => ({
      id: t.id,
      date: fromDateOnly(t.txnDate),
      amountMinor: Number(t.amountMinor),
      description: t.note,
    }));
  }

  /** What undoing this import would remove, stated before anything is. */
  async reversalPreview(userId: string, id: string) {
    const imp = await this.owned(userId, id);
    const [willRemove, editedCount, edited] = await Promise.all([
      this.prisma.transaction.count({
        where: { ...liveScope(userId), importId: id },
      }),
      this.prisma.transaction.count({
        where: { ...liveScope(userId), importId: id, editedSinceImport: true },
      }),
      this.editedList(userId, id),
    ]);
    return {
      importId: id,
      status: imp.status,
      canReverse: imp.status === 'COMMITTED',
      alreadyReversed: imp.status === 'REVERSED',
      willRemove,
      editedCount,
      edited,
    };
  }

  /**
   * Undoes an import: soft-deletes exactly the entries it created, in one
   * database transaction. Entries edited since the import need the person's
   * explicit acknowledgement first.
   */
  async reverse(userId: string, id: string, acknowledgeEdited: boolean) {
    const imp = await this.owned(userId, id);
    if (imp.status === 'REVERSED') {
      return { alreadyReversed: true as const, removed: 0, editedRemoved: 0 };
    }
    if (imp.status !== 'COMMITTED') {
      throw new ConflictException(
        'This import has not been added to your entries, so there is nothing to undo.',
      );
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.import.updateMany({
          where: { id, userId, status: 'COMMITTED' },
          data: { status: 'REVERSED', reversedAt: new Date() },
        });
        if (claimed.count === 0) {
          // A simultaneous undo got there first.
          return {
            alreadyReversed: true as const,
            removed: 0,
            editedRemoved: 0,
          };
        }
        const edited = await tx.transaction.count({
          where: {
            ...liveScope(userId),
            importId: id,
            editedSinceImport: true,
          },
        });
        if (edited > 0 && !acknowledgeEdited) {
          throw new ConflictException(
            `${edited} of these entries have been edited since the import. Confirm that they can be removed too.`,
          );
        }
        const removed = await tx.transaction.updateMany({
          where: { ...liveScope(userId), importId: id },
          data: { deletedAt: new Date() },
        });
        return {
          alreadyReversed: false as const,
          removed: removed.count,
          editedRemoved: edited,
        };
      });
    } catch (err) {
      if (err instanceof HttpException) throw err;
      this.log.error(`Reversal of import ${id} was rolled back`, err);
      throw new UserFacingException(
        'Nothing was removed because the import could not be completed. Your entries are unchanged, so you can try again.',
      );
    }
  }
}
