import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { categoryAcceptsDirection } from '../categories/category-rules';
import { merchantKey } from './merchant-key';

type Direction = 'EXPENSE' | 'INCOME';
type Db = PrismaService | Prisma.TransactionClient;

/**
 * Story 12.1. Merchant memory is read and written only for the person in the
 * session; every query is scoped by their id (Story 1.7). A remembered
 * category is only ever a suggestion: nothing here changes an entry.
 */
@Injectable()
export class MerchantsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The remembered category for a piece of text, if any. A memory whose
   * category was deleted, or no longer fits the direction, is no memory.
   */
  async suggest(userId: string, text: string, direction: Direction) {
    const key = merchantKey(text);
    if (!key) return { merchantKey: null, categoryId: null };
    const found = await this.remembered(this.prisma, userId, [key], direction);
    return { merchantKey: key, categoryId: found.get(key) ?? null };
  }

  /** Remembered categories for many keys at once, checked against the person's categories. */
  async remembered(
    db: Db,
    userId: string,
    keys: string[],
    direction: Direction,
  ): Promise<Map<string, string>> {
    if (keys.length === 0) return new Map();
    const rows = await db.merchantMemory.findMany({
      where: { userId, direction, merchantKey: { in: [...new Set(keys)] } },
    });
    const cats = await db.category.findMany({
      where: { userId, id: { in: rows.map((r) => r.categoryId) } },
      select: { id: true, type: true },
    });
    const typeOf = new Map(cats.map((c) => [c.id, c.type]));
    const out = new Map<string, string>();
    for (const r of rows) {
      const type = typeOf.get(r.categoryId);
      if (type && categoryAcceptsDirection(type, direction)) {
        out.set(r.merchantKey, r.categoryId);
      }
    }
    return out;
  }

  /**
   * The person filed an entry. A new merchant is remembered; the same choice
   * again is counted. A different choice from what is remembered is NOT
   * applied here: the person is asked first (remember), so memory never
   * changes behind their back. Returns what is remembered afterwards.
   */
  async learn(
    db: Db,
    userId: string,
    key: string,
    direction: Direction,
    categoryId: string,
  ): Promise<string> {
    const existing = await db.merchantMemory.findUnique({
      where: {
        userId_merchantKey_direction: { userId, merchantKey: key, direction },
      },
    });
    if (!existing) {
      await db.merchantMemory.create({
        data: { userId, merchantKey: key, direction, categoryId },
      });
      return categoryId;
    }
    const stillValid = await db.category.findFirst({
      where: { id: existing.categoryId, userId },
      select: { type: true },
    });
    if (!stillValid || !categoryAcceptsDirection(stillValid.type, direction)) {
      // The remembered category is gone, so there is nothing to ask about.
      await db.merchantMemory.update({
        where: { id: existing.id },
        data: { categoryId, confirmations: 1 },
      });
      return categoryId;
    }
    if (existing.categoryId === categoryId) {
      await db.merchantMemory.update({
        where: { id: existing.id },
        data: { confirmations: { increment: 1 } },
      });
    }
    return existing.categoryId;
  }

  /** The person said yes to "use this category for this merchant from now on". */
  async remember(
    userId: string,
    key: string,
    direction: Direction,
    categoryId: string,
  ) {
    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, userId },
      select: { type: true },
    });
    if (!category || !categoryAcceptsDirection(category.type, direction)) {
      throw new NotFoundException('Category not found.');
    }
    const row = await this.prisma.merchantMemory.upsert({
      where: {
        userId_merchantKey_direction: { userId, merchantKey: key, direction },
      },
      create: { userId, merchantKey: key, direction, categoryId },
      update: { categoryId, confirmations: 1 },
    });
    return {
      merchantKey: row.merchantKey,
      direction: row.direction,
      categoryId: row.categoryId,
    };
  }

  /** Forget one merchant. Past entries keep their categories. */
  async forget(userId: string, key: string, direction: Direction) {
    await this.prisma.merchantMemory.deleteMany({
      where: { userId, merchantKey: key, direction },
    });
    return { forgotten: true as const };
  }
}
