import {
  BadRequestException,
  ConflictException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/prisma/client';
import type { Transaction } from '../generated/prisma/client';
import { fromDateOnly, toDateOnly, todayInIST } from '../common/calendar';
import { liveScope } from './scope';
import { incomeWhere, spendingWhere, summariseFlows } from './totals';
import {
  categoryAcceptsDirection,
  typesFor,
} from '../categories/category-rules';
import {
  CreateTransactionDto,
  ListTransactionsQueryDto,
  TransactionKind,
  TransactionSort,
  UpdateTransactionDto,
} from './dto/transaction.dto';
import { FeaturesService } from '../features/features.service';
import { MerchantsService } from '../merchants/merchants.service';
import { merchantKey } from '../merchants/merchant-key';
import { hasStatementCode } from '../understanding/decoder/codes';

export interface TransactionView {
  id: string;
  amountMinor: number;
  direction: 'EXPENSE' | 'INCOME';
  date: string;
  categoryId: string | null;
  note: string | null;
  /** The import that created this entry, or null for one entered by hand. */
  importId: string | null;
  createdAt: Date;
  updatedAt: Date;
  /** Story 12.1, present only while merchant memory is on. */
  merchantKey?: string | null;
  categorySource?: 'USER' | 'MEMORY' | 'AI' | null;
  /** Story 12.3, present only while the decoder is on: offer "What does this mean?". */
  hasStatementCode?: boolean;
  /**
   * Story 12.1: set after an edit gives this merchant a category other than
   * the remembered one, so the app can ask whether to use the new one from
   * now on. Past entries never change.
   */
  memoryPrompt?: {
    merchantKey: string;
    rememberedCategoryId: string;
    newCategoryId: string;
  };
}

/** Usage window for category ordering: recent habits, not all-time. */
const SUGGESTION_WINDOW_DAYS = 90;
const DEFAULT_PAGE_SIZE = 50;
/** How long after a delete the entry can still be restored. */
export const UNDO_WINDOW_MS = 5 * 60_000;

/** Every order ends in a unique column, so it is total and paging is stable. */
const ORDERS: Record<
  TransactionSort,
  Prisma.TransactionOrderByWithRelationInput[]
> = {
  date_desc: [{ txnDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
  date_asc: [{ txnDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  amount_desc: [{ amountMinor: 'desc' }, { txnDate: 'desc' }, { id: 'desc' }],
  amount_asc: [{ amountMinor: 'asc' }, { txnDate: 'desc' }, { id: 'desc' }],
};

/** The rows each kind filter keeps; the same rules the totals use. */
const KIND_WHERE: Record<TransactionKind, Prisma.TransactionWhereInput> = {
  spending: spendingWhere,
  income: incomeWhere,
  investing: { category: { type: 'INVESTING' } },
  transfer: { category: { type: 'TRANSFER' } },
};

/** Makes \, % and _ match themselves inside a LIKE pattern. */
const escapeLike = (text: string) => text.replace(/[\\%_]/g, '\\$&');

const isUniqueViolation = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

@Injectable()
export class TransactionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly features: FeaturesService,
    private readonly merchants: MerchantsService,
  ) {}

  private get memoryOn() {
    return this.features.enabled('merchantMemory');
  }

  /**
   * The one place a transaction query is scoped. Every read goes through it,
   * so a request is always limited to the caller's own live rows and a
   * soft-deleted row can never leak into a figure.
   */
  private scope(userId: string): Prisma.TransactionWhereInput {
    return liveScope(userId);
  }

  private view(row: Transaction): TransactionView {
    const out: TransactionView = {
      id: row.id,
      amountMinor: Number(row.amountMinor),
      direction: row.direction,
      date: fromDateOnly(row.txnDate),
      categoryId: row.categoryId,
      note: row.note,
      importId: row.importId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
    if (this.memoryOn) {
      out.merchantKey = row.merchantKey;
      out.categorySource = row.categorySource;
    }
    if (this.features.enabled('statementDecoder')) {
      out.hasStatementCode = hasStatementCode(row.note);
    }
    return out;
  }

  private async checkCategory(
    userId: string,
    categoryId: string,
    direction: 'EXPENSE' | 'INCOME',
  ) {
    // Scoped by user: someone else's category is simply not found.
    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, userId },
    });
    if (!category) throw new NotFoundException('Category not found.');
    if (!categoryAcceptsDirection(category.type, direction)) {
      throw new BadRequestException(
        direction === 'EXPENSE'
          ? 'categoryId: that is an income category, so it cannot be used on a spending entry'
          : 'categoryId: that is a spending category, so it cannot be used on an income entry',
      );
    }
  }

  async create(userId: string, dto: CreateTransactionDto) {
    if (dto.categoryId) {
      await this.checkCategory(userId, dto.categoryId, dto.direction);
    }

    if (dto.clientRequestId) {
      const existing = await this.findByRequestId(userId, dto.clientRequestId);
      if (existing) return this.view(existing);
    }

    const memoryOn = this.memoryOn;
    const key = memoryOn ? merchantKey(dto.note) : null;
    try {
      const row = await this.prisma.transaction.create({
        data: {
          userId,
          direction: dto.direction,
          amountMinor: BigInt(dto.amountMinor),
          txnDate: toDateOnly(dto.date ?? todayInIST()),
          categoryId: dto.categoryId ?? null,
          note: dto.note ?? null,
          clientRequestId: dto.clientRequestId ?? null,
          ...(memoryOn
            ? {
                merchantKey: key,
                categorySource: dto.categoryId
                  ? (dto.categorySource ?? 'USER')
                  : null,
              }
            : {}),
        },
      });
      await this.recordActivity(userId);
      // Filing an entry teaches memory; a differing choice is never applied
      // silently (see MerchantsService.learn).
      if (key && dto.categoryId) {
        await this.merchants.learn(
          this.prisma,
          userId,
          key,
          dto.direction,
          dto.categoryId,
        );
      }
      return this.view(row);
    } catch (err) {
      // Two simultaneous submits with one key: the loser returns the winner.
      if (dto.clientRequestId && isUniqueViolation(err)) {
        const winner = await this.findByRequestId(userId, dto.clientRequestId);
        if (winner) return this.view(winner);
      }
      throw err;
    }
  }

  /** Story 9.7: when someone last recorded an entry, for later re-engagement. */
  private recordActivity(userId: string) {
    return this.prisma.user.update({
      where: { id: userId },
      data: { lastTransactionAt: new Date() },
      select: { id: true },
    });
  }

  private findByRequestId(userId: string, clientRequestId: string) {
    return this.prisma.transaction.findFirst({
      where: { userId, clientRequestId },
    });
  }

  /**
   * Filters combine (AND). Everything is applied in the query, so the page,
   * the total and the sums always describe the same filtered set.
   */
  private filterWhere(
    userId: string,
    q: ListTransactionsQueryDto,
  ): Prisma.TransactionWhereInput {
    if (q.from && q.to && q.from > q.to) {
      throw new BadRequestException(
        'from: the start date is after the end date',
      );
    }
    if (
      q.minAmountMinor !== undefined &&
      q.maxAmountMinor !== undefined &&
      q.minAmountMinor > q.maxAmountMinor
    ) {
      throw new BadRequestException(
        'minAmountMinor: the lowest amount is above the highest',
      );
    }
    if (q.categoryId && q.uncategorised) {
      throw new BadRequestException(
        'categoryId: choose a category or uncategorised, not both',
      );
    }

    const where: Prisma.TransactionWhereInput = this.scope(userId);
    if (q.from || q.to) {
      where.txnDate = {
        ...(q.from ? { gte: toDateOnly(q.from) } : {}),
        ...(q.to ? { lte: toDateOnly(q.to) } : {}),
      };
    }
    if (q.direction) where.direction = q.direction;
    if (q.kind) where.AND = [KIND_WHERE[q.kind]];
    if (q.uncategorised) where.categoryId = null;
    else if (q.categoryId) where.categoryId = q.categoryId;
    if (q.minAmountMinor !== undefined || q.maxAmountMinor !== undefined) {
      where.amountMinor = {
        ...(q.minAmountMinor !== undefined
          ? { gte: BigInt(q.minAmountMinor) }
          : {}),
        ...(q.maxAmountMinor !== undefined
          ? { lte: BigInt(q.maxAmountMinor) }
          : {}),
      };
    }
    // Parameterised, but Prisma passes LIKE wildcards through, so they are
    // escaped here: a search for "100%" or "_" must match those characters.
    if (q.q) {
      where.note = { contains: escapeLike(q.q), mode: 'insensitive' };
    }
    return where;
  }

  async list(userId: string, query: ListTransactionsQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const where = this.filterWhere(userId, query);

    const [total, rows, sums] = await Promise.all([
      this.prisma.transaction.count({ where }),
      this.prisma.transaction.findMany({
        where,
        orderBy: ORDERS[query.sort ?? 'date_desc'],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.transaction.groupBy({
        by: ['direction', 'categoryId'],
        where,
        _sum: { amountMinor: true },
      }),
    ]);

    const ids = [
      ...new Set(sums.flatMap((g) => (g.categoryId ? [g.categoryId] : []))),
    ];
    const types = new Map(
      (
        await this.prisma.category.findMany({
          where: { userId, id: { in: ids } },
          select: { id: true, type: true },
        })
      ).map((c) => [c.id, c.type]),
    );
    const flows = summariseFlows(
      sums.map((g) => ({
        direction: g.direction,
        categoryId: g.categoryId,
        amountMinor: Number(g._sum.amountMinor ?? 0n),
      })),
      (id) => types.get(id),
    );

    return {
      items: rows.map((r) => this.view(r)),
      page,
      pageSize,
      total,
      // Money in and money spent are never netted by sign; investing sits
      // outside both and transfers are in none of them (Story 10.2).
      sum: {
        incomeMinor: flows.incomeMinor,
        expenseMinor: flows.spendingMinor,
        investedNetMinor: flows.investedNetMinor,
      },
    };
  }

  private async findOwned(userId: string, id: string) {
    const row = await this.prisma.transaction.findFirst({
      where: { ...this.scope(userId), id },
    });
    if (!row) throw new NotFoundException('Transaction not found.');
    return row;
  }

  async update(userId: string, id: string, dto: UpdateTransactionDto) {
    const existing = await this.findOwned(userId, id);
    if (dto.categoryId) {
      await this.checkCategory(userId, dto.categoryId, existing.direction);
    }

    const data: Prisma.TransactionUncheckedUpdateInput = {};
    if (dto.amountMinor !== undefined) {
      data.amountMinor = BigInt(dto.amountMinor);
    }
    if (dto.date !== undefined) data.txnDate = toDateOnly(dto.date);
    if (dto.categoryId !== undefined) data.categoryId = dto.categoryId;
    if (dto.note !== undefined) data.note = dto.note;
    if (Object.keys(data).length === 0) return this.view(existing);
    const memoryOn = this.memoryOn;
    if (memoryOn) {
      if (dto.note !== undefined) data.merchantKey = merchantKey(dto.note);
      if (dto.categoryId !== undefined) {
        data.categorySource = dto.categoryId ? 'USER' : null;
      }
    }
    // An edit to an imported entry is remembered, so undoing the import can
    // warn before it removes work the person has done since.
    if (existing.importId) data.editedSinceImport = true;

    // Last write wins; the response is the stored state, not the request.
    const row = await this.prisma.transaction.update({
      where: { id: existing.id },
      data,
    });
    const out = this.view(row);
    const key =
      memoryOn && dto.categoryId
        ? (row.merchantKey ?? merchantKey(row.note))
        : null;
    if (key && dto.categoryId && dto.categoryId !== existing.categoryId) {
      const remembered = await this.merchants.learn(
        this.prisma,
        userId,
        key,
        row.direction,
        dto.categoryId,
      );
      if (remembered !== dto.categoryId) {
        out.memoryPrompt = {
          merchantKey: key,
          rememberedCategoryId: remembered,
          newCategoryId: dto.categoryId,
        };
      }
    }
    return out;
  }

  /** Soft delete: the row stays, hidden from every query, until undone. */
  async remove(userId: string, id: string) {
    const existing = await this.findOwned(userId, id);
    const deletedAt = new Date();
    await this.prisma.transaction.update({
      where: { id: existing.id },
      data: { deletedAt },
    });
    return {
      deleted: true as const,
      id: existing.id,
      undoUntil: new Date(deletedAt.getTime() + UNDO_WINDOW_MS),
    };
  }

  async restore(userId: string, id: string) {
    const row = await this.prisma.transaction.findFirst({
      where: { id, userId, deletedAt: { not: null } },
      include: { import: { select: { reversedAt: true } } },
    });
    if (!row?.deletedAt) throw new NotFoundException('Transaction not found.');

    // An entry removed by reversing its import is not one the person deleted,
    // so undo must not bring it back on its own (Story 5.8). Reversal is the
    // only way an imported entry's whole import gets a reversedAt.
    if (row.import?.reversedAt) {
      throw new ConflictException(
        'This entry was removed when its import was reversed, so it cannot be restored on its own.',
      );
    }

    if (Date.now() - row.deletedAt.getTime() > UNDO_WINDOW_MS) {
      throw new GoneException(
        'The time to undo this deletion has passed, so it can no longer be restored.',
      );
    }
    const restored = await this.prisma.transaction.update({
      where: { id: row.id },
      data: { deletedAt: null },
    });
    return this.view(restored);
  }

  /**
   * Categories for the entry sheet, most-used first. Ordering is derived
   * from recent transactions at query time (no stored counter): count in
   * the window, then most recent use, then the category's own order. A
   * category never used still appears, so a new user can still file things.
   */
  async suggestions(userId: string, direction: 'EXPENSE' | 'INCOME') {
    const since = new Date(Date.now() - SUGGESTION_WINDOW_DAYS * 86_400_000);

    const categories = await this.prisma.category.findMany({
      where: { userId, type: { in: typesFor(direction) } },
      orderBy: { createdAt: 'asc' },
    });
    const usage = await this.prisma.transaction.groupBy({
      by: ['categoryId'],
      where: {
        ...this.scope(userId),
        categoryId: { in: categories.map((c) => c.id) },
        createdAt: { gte: since },
      },
      _count: { _all: true },
      _max: { createdAt: true },
    });

    const stats = new Map(
      usage.map((u) => [
        u.categoryId,
        { count: u._count._all, last: u._max.createdAt?.getTime() ?? 0 },
      ]),
    );

    const ordered = categories
      .map((c, index) => ({ c, index, s: stats.get(c.id) }))
      .sort(
        (a, b) =>
          (b.s?.count ?? 0) - (a.s?.count ?? 0) ||
          (b.s?.last ?? 0) - (a.s?.last ?? 0) ||
          a.index - b.index,
      );

    return {
      items: ordered.map(({ c }) => ({
        id: c.id,
        name: c.name,
        type: c.type,
        icon: c.icon,
        colour: c.colour,
      })),
    };
  }
}
