import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/prisma/client';
import type { Category } from '../generated/prisma/client';
import {
  DEFAULT_CATEGORIES,
  categoryNameKey,
  defaultCategoryRows,
} from './default-categories';
import {
  CreateCategoryDto,
  DeleteCategoryQueryDto,
  UpdateCategoryDto,
} from './dto/category.dto';

export interface CategoryView {
  id: string;
  name: string;
  type: 'EXPENSE' | 'INCOME' | 'INVESTING' | 'TRANSFER';
  icon: string | null;
  colour: string | null;
  isDefault: boolean;
  transactionCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const KIND_LABEL: Record<string, string> = {
  EXPENSE: 'spending',
  INCOME: 'income',
  INVESTING: 'investing',
  TRANSFER: 'transfer',
};

const isUniqueViolation = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  private view(category: Category, transactionCount = 0): CategoryView {
    return {
      id: category.id,
      name: category.name,
      type: category.type,
      icon: category.icon,
      colour: category.colour,
      isDefault: category.defaultKey !== null,
      transactionCount,
      createdAt: category.createdAt,
      updatedAt: category.updatedAt,
    };
  }

  /** Live (not soft-deleted) transactions per category for one user. */
  private async countsByCategory(userId: string) {
    const groups = await this.prisma.transaction.groupBy({
      by: ['categoryId'],
      where: { userId, deletedAt: null },
      _count: { _all: true },
    });

    const counts = new Map<string | null, number>();
    for (const g of groups) counts.set(g.categoryId, g._count._all);
    return counts;
  }

  async list(userId: string) {
    const [categories, counts] = await Promise.all([
      this.prisma.category.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
      }),
      this.countsByCategory(userId),
    ]);

    return {
      items: categories.map((c) => this.view(c, counts.get(c.id) ?? 0)),
      uncategorisedCount: counts.get(null) ?? 0,
    };
  }

  /** Every lookup is scoped by user, so another user's id is simply not found. */
  private async findOwned(userId: string, id: string): Promise<Category> {
    const category = await this.prisma.category.findFirst({
      where: { id, userId },
    });

    if (!category) throw new NotFoundException('Category not found.');
    return category;
  }

  async create(userId: string, dto: CreateCategoryDto) {
    try {
      const category = await this.prisma.category.create({
        data: {
          userId,
          name: dto.name.trim().replace(/\s+/g, ' '),
          nameKey: categoryNameKey(dto.name),
          type: dto.type,
          icon: dto.icon ?? null,
          colour: dto.colour ?? null,
        },
      });
      return this.view(category);
    } catch (err) {
      if (isUniqueViolation(err)) throw this.duplicate(dto.name, dto.type);
      throw err;
    }
  }

  private duplicate(name: string, type: string) {
    const label = KIND_LABEL[type] ?? 'spending';
    return new ConflictException(
      `You already have a ${label} category called “${name.trim()}”.`,
    );
  }

  async update(userId: string, id: string, dto: UpdateCategoryDto) {
    const existing = await this.findOwned(userId, id);
    const data: Prisma.CategoryUpdateInput = {};

    if (dto.name !== undefined) {
      const key = categoryNameKey(dto.name);
      // Renaming to its own current name is a no-op, not a duplicate.
      if (key !== existing.nameKey || dto.name.trim() !== existing.name) {
        data.name = dto.name.trim().replace(/\s+/g, ' ');
        data.nameKey = key;
      }
    }
    if (dto.icon !== undefined) data.icon = dto.icon;
    if (dto.colour !== undefined) data.colour = dto.colour;

    if (Object.keys(data).length === 0) {
      return this.view(existing, await this.countFor(userId, id));
    }

    try {
      const updated = await this.prisma.category.update({
        where: { id: existing.id },
        data,
      });
      return this.view(updated, await this.countFor(userId, id));
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw this.duplicate(dto.name ?? existing.name, existing.type);
      }
      throw err;
    }
  }

  private countFor(userId: string, categoryId: string) {
    return this.prisma.transaction.count({
      where: { userId, categoryId, deletedAt: null },
    });
  }

  /**
   * Deleting a category never deletes transactions. With transactions
   * present the caller must choose: move them to another category of the
   * same type, or leave them uncategorised. Both paths are one atomic
   * write.
   */
  async remove(userId: string, id: string, query: DeleteCategoryQueryDto) {
    const category = await this.findOwned(userId, id);
    const affected = await this.countFor(userId, id);

    if (query.reassignTo && query.uncategorise) {
      throw new ConflictException(
        'Choose either a category to move entries to, or leave them without one.',
      );
    }

    if (affected > 0 && !query.reassignTo && !query.uncategorise) {
      throw new ConflictException(
        `This category has ${affected} ${affected === 1 ? 'entry' : 'entries'}. Choose where ${affected === 1 ? 'it' : 'they'} should go.`,
      );
    }

    let target: Category | null = null;
    if (query.reassignTo) {
      if (query.reassignTo === category.id) {
        throw new ConflictException(
          'Entries cannot be moved to the category being deleted.',
        );
      }
      target = await this.prisma.category.findFirst({
        where: { id: query.reassignTo, userId },
      });
      if (!target || target.type !== category.type) {
        throw new ConflictException(
          'Choose another category of the same kind (spending, income, investing or transfer).',
        );
      }
    }

    const moved = await this.prisma.$transaction(async (tx) => {
      // Soft-deleted rows move too, so an undo later lands in the same place.
      const result = await tx.transaction.updateMany({
        where: { userId, categoryId: category.id },
        data: { categoryId: target ? target.id : null },
      });
      await tx.category.delete({ where: { id: category.id } });
      return result.count;
    });

    return { deleted: true, transactionsReassigned: moved };
  }

  /**
   * Recreates starting categories the user no longer has. Matched by the
   * stable default key, so a renamed default is not duplicated; a custom
   * category that already uses the same name is left alone.
   */
  async restoreDefaults(userId: string) {
    const existing = await this.prisma.category.findMany({
      where: { userId },
      select: { defaultKey: true, type: true, nameKey: true },
    });

    const haveKeys = new Set(existing.map((c) => c.defaultKey));
    const haveNames = new Set(existing.map((c) => `${c.type}:${c.nameKey}`));

    const missing = defaultCategoryRows().filter(
      (row) =>
        !haveKeys.has(row.defaultKey) &&
        !haveNames.has(`${row.type}:${row.nameKey}`),
    );

    if (missing.length === 0) return { restored: 0 };

    const result = await this.prisma.category.createMany({
      data: missing.map((row) => ({ ...row, userId })),
      skipDuplicates: true,
    });

    return { restored: result.count };
  }

  static readonly defaultCount = DEFAULT_CATEGORIES.length;
}
