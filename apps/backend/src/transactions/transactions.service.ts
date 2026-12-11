import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/prisma/client';
import type { Transaction } from '../generated/prisma/client';
import { fromDateOnly, toDateOnly, todayInIST } from '../common/calendar';
import {
  CreateTransactionDto,
  ListTransactionsQueryDto,
} from './dto/transaction.dto';

export interface TransactionView {
  id: string;
  amountMinor: number;
  direction: 'EXPENSE' | 'INCOME';
  date: string;
  categoryId: string | null;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Usage window for category ordering: recent habits, not all-time. */
const SUGGESTION_WINDOW_DAYS = 90;
const DEFAULT_PAGE_SIZE = 50;

const isUniqueViolation = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

@Injectable()
export class TransactionsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The one place a transaction query is scoped. Every read goes through it,
   * so a request is always limited to the caller's own live rows and a
   * soft-deleted row can never leak into a figure.
   */
  private scope(userId: string): Prisma.TransactionWhereInput {
    return { userId, deletedAt: null };
  }

  private view(row: Transaction): TransactionView {
    return {
      id: row.id,
      amountMinor: Number(row.amountMinor),
      direction: row.direction,
      date: fromDateOnly(row.txnDate),
      categoryId: row.categoryId,
      note: row.note,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  async create(userId: string, dto: CreateTransactionDto) {
    if (dto.categoryId) {
      // Scoped by user: someone else's category is simply not found.
      const category = await this.prisma.category.findFirst({
        where: { id: dto.categoryId, userId },
      });
      if (!category) throw new NotFoundException('Category not found.');
      if (category.type !== dto.direction) {
        throw new BadRequestException(
          dto.direction === 'EXPENSE'
            ? 'categoryId: that is an income category, so it cannot be used on a spending entry'
            : 'categoryId: that is a spending category, so it cannot be used on an income entry',
        );
      }
    }

    if (dto.clientRequestId) {
      const existing = await this.findByRequestId(userId, dto.clientRequestId);
      if (existing) return this.view(existing);
    }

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
        },
      });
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

  private findByRequestId(userId: string, clientRequestId: string) {
    return this.prisma.transaction.findFirst({
      where: { userId, clientRequestId },
    });
  }

  /**
   * Newest first by transaction date. createdAt then id break ties, so the
   * order is total and paging neither skips nor repeats rows.
   */
  async list(userId: string, query: ListTransactionsQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const where = this.scope(userId);

    const [total, rows] = await Promise.all([
      this.prisma.transaction.count({ where }),
      this.prisma.transaction.findMany({
        where,
        orderBy: [{ txnDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return { items: rows.map((r) => this.view(r)), page, pageSize, total };
  }

  /**
   * Categories for the entry sheet, most-used first. Ordering is derived
   * from recent transactions at query time (no stored counter): count in
   * the window, then most recent use, then the category's own order. A
   * category never used still appears, so a new user can still file things.
   */
  async suggestions(userId: string, direction: 'EXPENSE' | 'INCOME') {
    const since = new Date(Date.now() - SUGGESTION_WINDOW_DAYS * 86_400_000);

    const [categories, usage] = await Promise.all([
      this.prisma.category.findMany({
        where: { userId, type: direction },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.transaction.groupBy({
        by: ['categoryId'],
        where: {
          ...this.scope(userId),
          direction,
          categoryId: { not: null },
          createdAt: { gte: since },
        },
        _count: { _all: true },
        _max: { createdAt: true },
      }),
    ]);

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
