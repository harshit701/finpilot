import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { FeaturesService } from '../features/features.service';
import { MerchantsService } from '../merchants/merchants.service';
import { merchantKey } from '../merchants/merchant-key';
import { categoryAcceptsDirection } from '../categories/category-rules';
import { Prisma } from '../generated/prisma/client';
import type { Import } from '../generated/prisma/client';
import { fromDateOnly, toDateOnly } from '../common/calendar';
import { liveScope } from '../transactions/scope';
import { readRow } from './parsing/row-reader';
import type { Direction } from './parsing/row-reader';
import { readAmount } from './parsing/amount';
import type { ColumnMapping } from './parsing/structure';
import {
  SIMILAR,
  WITHIN_FILE_SIMILAR,
  groupPrefix,
  rowKey as makeRowKey,
  normaliseDescription,
  similarity,
} from './parsing/normalise';
import { MAX_DESCRIPTION, dominantProblem, judge } from './parsing/validate';
import type { Values } from './parsing/validate';
import {
  AssignGroupDto,
  BulkDuplicatesDto,
  GroupsQueryDto,
  PatchRowDto,
  RowsQueryDto,
} from './dto/rows.dto';

type Tx = Prisma.TransactionClient;

/** Statuses of rows that could still become transactions. */
const LIVE = [
  'READY',
  'NEEDS_ATTENTION',
  'SUSPECTED_DUPLICATE',
  'CONFIRMED_NOT_DUPLICATE',
] as const;
const CHUNK = 2000;
const NO_GROUP = '(no description)';

export interface RowView {
  id: string;
  position: number;
  sourceRow: number;
  cells: string[];
  date: string | null;
  amountMinor: number | null;
  direction: Direction | null;
  description: string | null;
  status: string;
  problem: string | null;
  autoExcluded: boolean;
  categoryId: string | null;
  duplicate: {
    confidence: string | null;
    existing: {
      id: string;
      date: string;
      amountMinor: number;
      direction: Direction;
      description: string | null;
      categoryId: string | null;
    } | null;
    matchedRow: {
      id: string;
      position: number;
      description: string | null;
    } | null;
  } | null;
}

interface StagedRow {
  id: string;
  position: number;
  date: string | null;
  amountMinor: number | null;
  direction: Direction | null;
  description: string | null;
  status: string;
}

@Injectable()
export class ImportRowsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly features: FeaturesService,
    private readonly merchants: MerchantsService,
  ) {}

  private async owned(userId: string, id: string): Promise<Import> {
    const row = await this.prisma.import.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundException('Import not found.');
    return row;
  }

  private assertOpen(imp: Import) {
    if (imp.status === 'COMMITTED' || imp.status === 'REVERSED') {
      throw new BadRequestException(
        'This import has already been added, so its rows can no longer be changed.',
      );
    }
    if (imp.status === 'UPLOADED') {
      throw new BadRequestException(
        'Confirm how the columns are matched before reviewing rows.',
      );
    }
  }

  // ------------------------------------------------------------------ staging

  /**
   * Reads every raw row through the mapping, judges it by the same rules as
   * manual entry, then looks for duplicates and groups. Re-running it after
   * the mapping changes starts again from the original cells.
   */
  async stage(tx: Tx, imp: Import, mapping: ColumnMapping) {
    const rows = await tx.importRow.findMany({
      where: { importId: imp.id, userId: imp.userId },
      orderBy: { position: 'asc' },
      select: { id: true, rawData: true },
    });

    const cols = {
      ids: [] as string[],
      dates: [] as (string | null)[],
      amounts: [] as (string | null)[],
      dirs: [] as (string | null)[],
      descs: [] as (string | null)[],
      statuses: [] as string[],
      reasons: [] as (string | null)[],
      autos: [] as string[],
    };
    for (const r of rows) {
      const read = readRow(r.rawData as unknown as string[], mapping);
      const verdict = judge(read, {
        readProblem:
          read.problems.find((p) => p.severity === 'unusable') ??
          read.problems[0],
      });
      cols.ids.push(r.id);
      cols.dates.push(read.date);
      cols.amounts.push(
        read.amountMinor === null ? null : String(read.amountMinor),
      );
      cols.dirs.push(read.direction);
      cols.descs.push(read.description);
      cols.statuses.push(verdict.status);
      cols.reasons.push(verdict.reason);
      cols.autos.push(verdict.auto ? 'true' : 'false');
    }

    for (let i = 0; i < cols.ids.length; i += CHUNK) {
      const s = <T>(a: T[]) => a.slice(i, i + CHUNK);
      await tx.$executeRaw`
        UPDATE "import_rows" AS r SET
          "parsed_date" = v.d::date,
          "parsed_amount_minor" = v.a::bigint,
          "parsed_direction" = v.dir::"TransactionDirection",
          "parsed_description" = v.descr,
          "row_status" = v.st::"ImportRowStatus",
          "problem_reason" = v.reason,
          "auto_excluded" = v.auto::boolean,
          "parsed_category_id" = NULL,
          "duplicate_of_transaction_id" = NULL,
          "duplicate_of_row_id" = NULL,
          "duplicate_confidence" = NULL
        FROM unnest(
          ${s(cols.ids)}::text[], ${s(cols.dates)}::text[], ${s(cols.amounts)}::text[],
          ${s(cols.dirs)}::text[], ${s(cols.descs)}::text[], ${s(cols.statuses)}::text[],
          ${s(cols.reasons)}::text[], ${s(cols.autos)}::text[]
        ) AS v(id, d, a, dir, descr, st, reason, auto)
        WHERE r."id" = v.id
          AND r."import_id" = ${imp.id}
          AND r."user_id" = ${imp.userId}`;
    }
    await this.rescan(tx, imp);
  }

  /**
   * Recomputes everything that depends on the other rows: row keys, groups,
   * duplicate flags and the import's date range. A row the person has already
   * decided about (not a duplicate, excluded) keeps that decision.
   */
  async rescan(tx: Tx, imp: Import) {
    const rows = await tx.importRow.findMany({
      where: { importId: imp.id, userId: imp.userId },
      orderBy: { position: 'asc' },
      select: {
        id: true,
        position: true,
        parsedDate: true,
        parsedAmountMinor: true,
        parsedDirection: true,
        parsedDescription: true,
        rowStatus: true,
      },
    });
    const staged: StagedRow[] = rows.map((r) => ({
      id: r.id,
      position: r.position,
      date: r.parsedDate ? fromDateOnly(r.parsedDate) : null,
      amountMinor:
        r.parsedAmountMinor === null ? null : Number(r.parsedAmountMinor),
      direction: r.parsedDirection,
      description: r.parsedDescription,
      status: r.rowStatus,
    }));

    // Keys: the nth identical row in the file gets occurrence n.
    const seen = new Map<string, number>();
    const keys = new Map<string, string>();
    for (const r of staged) {
      if (r.date === null || r.amountMinor === null || r.direction === null)
        continue;
      const base = `${r.date}|${r.amountMinor}|${r.direction}|${normaliseDescription(r.description)}`;
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      keys.set(
        r.id,
        makeRowKey(r.date, r.amountMinor, r.direction, r.description, n),
      );
    }

    const candidates = staged.filter(
      (r) =>
        keys.has(r.id) &&
        ['READY', 'SUSPECTED_DUPLICATE', 'CONFIRMED_NOT_DUPLICATE'].includes(
          r.status,
        ),
    );

    // Evidence from existing entries.
    const dates = candidates.map((c) => c.date!).sort();
    const existing = await tx.transaction.findMany({
      where: {
        ...liveScope(imp.userId),
        txnDate: {
          gte: toDateOnly(dates[0] ?? '2000-01-01'),
          lte: toDateOnly(dates[dates.length - 1] ?? '2000-01-01'),
        },
      },
      select: {
        id: true,
        txnDate: true,
        amountMinor: true,
        direction: true,
        note: true,
      },
    });
    const byBase = new Map<string, typeof existing>();
    for (const t of existing) {
      const k = `${fromDateOnly(t.txnDate)}|${Number(t.amountMinor)}|${t.direction}`;
      byBase.set(k, [...(byBase.get(k) ?? []), t]);
    }

    // A row imported before whose transaction still exists, even if edited.
    const keyList = [...keys.values()];
    const linked = keyList.length
      ? await tx.importRow.findMany({
          where: {
            userId: imp.userId,
            rowKey: { in: keyList },
            transactionId: { not: null },
            importId: { not: imp.id },
          },
          select: { rowKey: true, transactionId: true },
        })
      : [];
    const liveLinked = linked.length
      ? await tx.transaction.findMany({
          where: {
            ...liveScope(imp.userId),
            id: { in: linked.map((l) => l.transactionId!) },
          },
          select: { id: true, note: true },
        })
      : [];
    const liveById = new Map(liveLinked.map((t) => [t.id, t]));
    const linkByKey = new Map<string, string[]>();
    for (const l of linked) {
      if (l.transactionId && liveById.has(l.transactionId)) {
        linkByKey.set(l.rowKey!, [
          ...(linkByKey.get(l.rowKey!) ?? []),
          l.transactionId,
        ]);
      }
    }

    // Earlier answers.
    const decided = new Set(
      (
        await tx.duplicateDecision.findMany({
          where: { userId: imp.userId, rowKey: { in: keyList } },
          select: { rowKey: true, matchedRef: true },
        })
      ).map((d) => `${d.rowKey}|${d.matchedRef}`),
    );

    interface Out {
      status: string;
      txId: string | null;
      rowId: string | null;
      confidence: string | null;
    }
    const out = new Map<string, Out>();
    const earlier = new Map<string, StagedRow[]>();
    for (const r of candidates) {
      const key = keys.get(r.id)!;
      const base = `${r.date}|${r.amountMinor}|${r.direction}`;
      let txId: string | null = null;
      let rowId: string | null = null;
      let confidence: string | null = null;

      // 1. Existing entries: the baseline is date, amount and direction.
      const options: { id: string; score: number; linked: boolean }[] = [];
      for (const t of byBase.get(base) ?? []) {
        options.push({
          id: t.id,
          score: similarity(r.description, t.note),
          linked: false,
        });
      }
      for (const id of linkByKey.get(key) ?? []) {
        options.push({ id, score: 1, linked: true });
      }
      const open = options.filter((o) => !decided.has(`${key}|${o.id}`));
      if (open.length > 0) {
        open.sort(
          (a, b) => Number(b.linked) - Number(a.linked) || b.score - a.score,
        );
        txId = open[0].id;
        confidence =
          open[0].linked || open[0].score >= SIMILAR ? 'likely' : 'possible';
      } else if (!decided.has(`${key}|`)) {
        // 2. Inside the file: an earlier row that reads the same.
        const match = (earlier.get(base) ?? []).find(
          (e) =>
            similarity(e.description, r.description) >= WITHIN_FILE_SIMILAR,
        );
        if (match) {
          rowId = match.id;
          confidence = 'likely';
        }
      }
      const flagged = txId !== null || rowId !== null;
      out.set(r.id, {
        status:
          r.status === 'CONFIRMED_NOT_DUPLICATE'
            ? 'CONFIRMED_NOT_DUPLICATE'
            : flagged
              ? 'SUSPECTED_DUPLICATE'
              : 'READY',
        txId,
        rowId,
        confidence,
      });
      earlier.set(base, [...(earlier.get(base) ?? []), r]);
    }

    // Write back: key, group, status and duplicate fields for every row.
    const ids: string[] = [];
    const rowKeys: (string | null)[] = [];
    const groups: (string | null)[] = [];
    const statuses: string[] = [];
    const dupTx: (string | null)[] = [];
    const dupRow: (string | null)[] = [];
    const conf: (string | null)[] = [];
    let from: string | null = null;
    let to: string | null = null;
    for (const r of staged) {
      const o = out.get(r.id);
      ids.push(r.id);
      rowKeys.push(keys.get(r.id) ?? null);
      groups.push(groupPrefix(r.description) || NO_GROUP);
      statuses.push(o ? o.status : r.status);
      dupTx.push(o?.txId ?? null);
      dupRow.push(o?.rowId ?? null);
      conf.push(o?.confidence ?? null);
      if (r.date && !['UNUSABLE', 'EXCLUDED'].includes(r.status)) {
        if (from === null || r.date < from) from = r.date;
        if (to === null || r.date > to) to = r.date;
      }
    }
    for (let i = 0; i < ids.length; i += CHUNK) {
      const s = <T>(a: T[]) => a.slice(i, i + CHUNK);
      await tx.$executeRaw`
        UPDATE "import_rows" AS r SET
          "row_key" = v.k,
          "similarity_group" = v.g,
          "row_status" = v.st::"ImportRowStatus",
          "duplicate_of_transaction_id" = v.dt,
          "duplicate_of_row_id" = v.dr,
          "duplicate_confidence" = v.c
        FROM unnest(
          ${s(ids)}::text[], ${s(rowKeys)}::text[], ${s(groups)}::text[],
          ${s(statuses)}::text[], ${s(dupTx)}::text[], ${s(dupRow)}::text[],
          ${s(conf)}::text[]
        ) AS v(id, k, g, st, dt, dr, c)
        WHERE r."id" = v.id
          AND r."import_id" = ${imp.id}
          AND r."user_id" = ${imp.userId}`;
    }
    await tx.import.update({
      where: { id: imp.id },
      data: {
        dateRangeStart: from ? toDateOnly(from) : null,
        dateRangeEnd: to ? toDateOnly(to) : null,
      },
    });
  }

  // ------------------------------------------------------------------- reading

  async counts(importId: string, userId: string) {
    const g = await this.prisma.importRow.groupBy({
      by: ['rowStatus'],
      where: { importId, userId },
      _count: { _all: true },
    });
    const n = (s: string) => g.find((x) => x.rowStatus === s)?._count._all ?? 0;
    const total = g.reduce((a, x) => a + x._count._all, 0);
    return {
      total,
      ready: n('READY'),
      needsAttention: n('NEEDS_ATTENTION'),
      unusable: n('UNUSABLE'),
      excluded: n('EXCLUDED'),
      duplicates: n('SUSPECTED_DUPLICATE'),
      notDuplicates: n('CONFIRMED_NOT_DUPLICATE'),
    };
  }

  private whereForView(view: string | undefined) {
    switch (view) {
      case 'attention':
        return { in: ['NEEDS_ATTENTION', 'UNUSABLE'] };
      case 'duplicates':
        return { in: ['SUSPECTED_DUPLICATE', 'CONFIRMED_NOT_DUPLICATE'] };
      case 'excluded':
        return { in: ['EXCLUDED'] };
      case 'ready':
        return { in: ['READY'] };
      case 'import':
        return { in: ['READY', 'CONFIRMED_NOT_DUPLICATE'] };
      default:
        return undefined;
    }
  }

  private async toViews(
    importId: string,
    userId: string,
    rows: Prisma.ImportRowGetPayload<object>[],
  ): Promise<RowView[]> {
    const txIds = rows
      .map((r) => r.duplicateOfTransactionId)
      .filter((x): x is string => !!x);
    const rowIds = rows
      .map((r) => r.duplicateOfRowId)
      .filter((x): x is string => !!x);
    const [txns, peers] = await Promise.all([
      this.prisma.transaction.findMany({
        where: { ...liveScope(userId), id: { in: txIds } },
      }),
      this.prisma.importRow.findMany({
        where: { id: { in: rowIds }, importId, userId },
        select: { id: true, position: true, parsedDescription: true },
      }),
    ]);
    const tById = new Map(txns.map((t) => [t.id, t]));
    const pById = new Map(peers.map((p) => [p.id, p]));

    return rows.map((r) => {
      const t = r.duplicateOfTransactionId
        ? tById.get(r.duplicateOfTransactionId)
        : undefined;
      const p = r.duplicateOfRowId ? pById.get(r.duplicateOfRowId) : undefined;
      return {
        id: r.id,
        position: r.position,
        sourceRow: r.sourceRow,
        cells: r.rawData as unknown as string[],
        date: r.parsedDate ? fromDateOnly(r.parsedDate) : null,
        amountMinor:
          r.parsedAmountMinor === null ? null : Number(r.parsedAmountMinor),
        direction: r.parsedDirection,
        description: r.parsedDescription,
        status: r.rowStatus,
        problem: r.problemReason,
        autoExcluded: r.autoExcluded,
        categoryId: r.parsedCategoryId,
        duplicate:
          t || p
            ? {
                confidence: r.duplicateConfidence,
                existing: t
                  ? {
                      id: t.id,
                      date: fromDateOnly(t.txnDate),
                      amountMinor: Number(t.amountMinor),
                      direction: t.direction,
                      description: t.note,
                      categoryId: t.categoryId,
                    }
                  : null,
                matchedRow: p
                  ? {
                      id: p.id,
                      position: p.position,
                      description: p.parsedDescription,
                    }
                  : null,
              }
            : null,
      };
    });
  }

  async list(userId: string, id: string, q: RowsQueryDto) {
    const imp = await this.owned(userId, id);
    if (imp.status === 'UPLOADED') {
      throw new BadRequestException(
        'Confirm how the columns are matched first.',
      );
    }
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 50;
    const status = this.whereForView(q.view);
    const where: Prisma.ImportRowWhereInput = {
      importId: imp.id,
      userId,
      ...(status ? { rowStatus: status as never } : {}),
    };
    const [total, rows, counts, problems] = await Promise.all([
      this.prisma.importRow.count({ where }),
      this.prisma.importRow.findMany({
        where,
        orderBy: { position: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.counts(imp.id, userId),
      this.prisma.importRow.findMany({
        where: { importId: imp.id, userId, rowStatus: 'UNUSABLE' },
        select: { problemReason: true },
        take: 5000,
      }),
    ]);

    const items = await this.toViews(imp.id, userId, rows);

    return {
      items,
      page,
      pageSize,
      total,
      counts,
      // When nearly every row is unusable for one reason, it is said once.
      pattern: dominantProblem(
        problems.map((p) => p.problemReason),
        counts.total,
      ),
    };
  }

  // ------------------------------------------------------------------ correcting

  async patchRow(userId: string, id: string, rowId: string, dto: PatchRowDto) {
    const imp = await this.owned(userId, id);
    this.assertOpen(imp);
    const row = await this.prisma.importRow.findFirst({
      where: { id: rowId, importId: imp.id, userId },
    });
    if (!row) throw new NotFoundException('Row not found.');

    const data: Prisma.ImportRowUpdateInput = {};
    let values: Values = {
      date: row.parsedDate ? fromDateOnly(row.parsedDate) : null,
      amountMinor:
        row.parsedAmountMinor === null ? null : Number(row.parsedAmountMinor),
      direction: row.parsedDirection,
      description: row.parsedDescription,
    };

    if (dto.date !== undefined) values = { ...values, date: dto.date };
    if (dto.description !== undefined) {
      const d = dto.description.replace(/\s+/g, ' ').trim();
      values = { ...values, description: d === '' ? null : d };
    }
    if (dto.direction !== undefined)
      values = { ...values, direction: dto.direction };
    if (dto.amount !== undefined) {
      const r = readAmount(dto.amount);
      if (!r.ok) throw new BadRequestException(r.message);
      if (r.negative) {
        throw new BadRequestException(
          'Enter the amount without a minus sign. The direction says whether it is money out or in.',
        );
      }
      values = { ...values, amountMinor: r.minor };
    }

    // The person's own choice to leave a row out, or to bring it back.
    const edited =
      dto.date !== undefined ||
      dto.amount !== undefined ||
      dto.description !== undefined ||
      dto.direction !== undefined;
    const wasExcluded = row.rowStatus === 'EXCLUDED';
    let status: string;
    let reason: string | null;
    let auto = false;
    if (dto.excluded === true) {
      status = 'EXCLUDED';
      reason = 'Left out by you.';
    } else if (wasExcluded && dto.excluded === undefined && !edited) {
      status = 'EXCLUDED';
      reason = row.problemReason;
      auto = row.autoExcluded;
    } else {
      // Bringing a row back, or correcting one that was left out, is the
      // person's call, so a balance line is no longer set aside automatically.
      const verdict = judge(values, { keepBalanceLines: wasExcluded });
      status = verdict.status;
      reason = verdict.reason;
      auto = verdict.auto;
      if (status === 'EXCLUDED' && dto.excluded === false) {
        status = 'UNUSABLE';
        reason = 'The amount is zero. Enter an amount to add this row.';
        auto = false;
      }
    }

    if (dto.categoryId !== undefined) {
      if (dto.categoryId === null) data.parsedCategoryId = null;
      else {
        await this.checkCategory(userId, dto.categoryId, values.direction);
        data.parsedCategoryId = dto.categoryId;
      }
    }

    await this.prisma.$transaction(async (tx) => {
      // Marking "not a duplicate" or back again is remembered (Story 5.5).
      if (dto.notDuplicate !== undefined) {
        if (dto.notDuplicate) {
          if (row.rowKey) {
            await tx.duplicateDecision.upsert({
              where: {
                userId_rowKey_matchedRef: {
                  userId,
                  rowKey: row.rowKey,
                  matchedRef: row.duplicateOfTransactionId ?? '',
                },
              },
              create: {
                userId,
                rowKey: row.rowKey,
                matchedRef: row.duplicateOfTransactionId ?? '',
              },
              update: {},
            });
          }
          if (row.rowStatus === 'SUSPECTED_DUPLICATE')
            status = 'CONFIRMED_NOT_DUPLICATE';
        } else if (row.rowStatus === 'CONFIRMED_NOT_DUPLICATE') {
          if (row.rowKey) {
            await tx.duplicateDecision.deleteMany({
              where: { userId, rowKey: row.rowKey },
            });
          }
          status = 'READY';
        }
      } else if (
        row.rowStatus === 'CONFIRMED_NOT_DUPLICATE' &&
        status === 'READY'
      ) {
        status = 'CONFIRMED_NOT_DUPLICATE';
      }

      await tx.importRow.update({
        where: { id: row.id },
        data: {
          ...data,
          parsedDate: values.date ? toDateOnly(values.date) : null,
          parsedAmountMinor:
            values.amountMinor === null ? null : BigInt(values.amountMinor),
          parsedDirection: values.direction,
          parsedDescription: values.description,
          rowStatus: status as never,
          problemReason: reason,
          autoExcluded: auto,
        },
      });
      await this.rescan(tx, imp);
    });

    const fresh = await this.prisma.importRow.findFirst({
      where: { id: row.id, userId },
    });
    const views = fresh ? await this.toViews(imp.id, userId, [fresh]) : [];
    return { row: views[0] ?? null, counts: await this.counts(imp.id, userId) };
  }

  private async checkCategory(
    userId: string,
    categoryId: string,
    direction: Direction | null,
  ) {
    const c = await this.prisma.category.findFirst({
      where: { id: categoryId, userId },
    });
    if (!c) throw new NotFoundException('Category not found.');
    if (direction && !categoryAcceptsDirection(c.type, direction)) {
      throw new BadRequestException(
        direction === 'EXPENSE'
          ? 'That is an income category, so it cannot be used on a money out row.'
          : 'That is a spending category, so it cannot be used on a money in row.',
      );
    }
  }

  /** Skip or add every flagged duplicate, optionally only inside a date range. */
  async bulkDuplicates(userId: string, id: string, dto: BulkDuplicatesDto) {
    const imp = await this.owned(userId, id);
    this.assertOpen(imp);
    if (dto.from && dto.to && dto.from > dto.to) {
      throw new BadRequestException('The start date is after the end date.');
    }
    const range: Prisma.ImportRowWhereInput =
      dto.from || dto.to
        ? {
            parsedDate: {
              ...(dto.from ? { gte: toDateOnly(dto.from) } : {}),
              ...(dto.to ? { lte: toDateOnly(dto.to) } : {}),
            },
          }
        : {};
    const base = { importId: imp.id, userId, ...range };

    const changed = await this.prisma.$transaction(async (tx) => {
      if (dto.action === 'add_all') {
        const rows = await tx.importRow.findMany({
          where: { ...base, rowStatus: 'SUSPECTED_DUPLICATE' },
          select: { id: true, rowKey: true, duplicateOfTransactionId: true },
        });
        if (rows.length) {
          await tx.duplicateDecision.createMany({
            data: rows
              .filter((r) => r.rowKey)
              .map((r) => ({
                userId,
                rowKey: r.rowKey!,
                matchedRef: r.duplicateOfTransactionId ?? '',
              })),
            skipDuplicates: true,
          });
          await tx.importRow.updateMany({
            where: { id: { in: rows.map((r) => r.id) } },
            data: { rowStatus: 'CONFIRMED_NOT_DUPLICATE' },
          });
        }
        return rows.length;
      }
      const rows = await tx.importRow.findMany({
        where: { ...base, rowStatus: 'CONFIRMED_NOT_DUPLICATE' },
        select: { id: true, rowKey: true },
      });
      if (rows.length) {
        await tx.duplicateDecision.deleteMany({
          where: {
            userId,
            rowKey: { in: rows.map((r) => r.rowKey!).filter(Boolean) },
          },
        });
        await tx.importRow.updateMany({
          where: { id: { in: rows.map((r) => r.id) } },
          data: { rowStatus: 'SUSPECTED_DUPLICATE' },
        });
      }
      return rows.length;
    });
    // "Skip all" leaves already-flagged rows as they are; report how many are skipped now.
    const counts = await this.counts(imp.id, userId);
    return { changed, counts };
  }

  // ------------------------------------------------------------------- grouping

  private async history(userId: string) {
    const rows = await this.prisma.transaction.findMany({
      where: {
        ...liveScope(userId),
        categoryId: { not: null },
        note: { not: null },
      },
      select: { note: true, direction: true, categoryId: true },
      orderBy: { createdAt: 'desc' },
      take: 20000,
    });
    const tally = new Map<string, Map<string, number>>();
    for (const r of rows) {
      const g = groupPrefix(r.note);
      if (!g) continue;
      const k = `${r.direction}|${g}`;
      const m = tally.get(k) ?? new Map<string, number>();
      m.set(r.categoryId!, (m.get(r.categoryId!) ?? 0) + 1);
      tally.set(k, m);
    }
    return tally;
  }

  async groups(userId: string, id: string, q: GroupsQueryDto) {
    const imp = await this.owned(userId, id);
    if (imp.status === 'UPLOADED') {
      throw new BadRequestException(
        'Confirm how the columns are matched first.',
      );
    }
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 50;
    const where: Prisma.ImportRowWhereInput = {
      importId: imp.id,
      userId,
      rowStatus: { in: [...LIVE] },
      parsedDirection: { not: null },
    };
    const [agg, cats, hist, names] = await Promise.all([
      this.prisma.importRow.groupBy({
        by: ['similarityGroup', 'parsedDirection'],
        where,
        _count: { _all: true, parsedCategoryId: true },
        _sum: { parsedAmountMinor: true },
        _min: { parsedDescription: true, parsedCategoryId: true },
        _max: { parsedCategoryId: true },
      }),
      this.prisma.category.findMany({ where: { userId } }),
      this.history(userId),
      Promise.resolve(null),
    ]);
    void names;
    const catById = new Map(cats.map((c) => [c.id, c]));

    // Story 12.1: while merchant memory is on, a group whose merchant the
    // person has filed before is suggested from that memory first.
    const memoryOn = this.features.enabled('merchantMemory');
    const memory = new Map<string, string>();
    if (memoryOn) {
      for (const dir of ['EXPENSE', 'INCOME'] as const) {
        const keys = agg
          .filter((g) => g.parsedDirection === dir)
          .map((g) => merchantKey(g._min.parsedDescription))
          .filter((k): k is string => k !== null);
        const found = await this.merchants.remembered(
          this.prisma,
          userId,
          keys,
          dir,
        );
        for (const [k, c] of found) memory.set(`${dir}|${k}`, c);
      }
    }

    const all = agg.map((g) => {
      const key = g.similarityGroup ?? NO_GROUP;
      const dir = g.parsedDirection!;
      const count = g._count._all;
      const assignedCount = g._count.parsedCategoryId;
      const state =
        assignedCount === 0
          ? 'none'
          : assignedCount === count &&
              g._min.parsedCategoryId === g._max.parsedCategoryId
            ? 'assigned'
            : 'mixed';
      const tally = hist.get(`${dir}|${key}`);
      let suggestion: {
        categoryId: string;
        matches: number;
        source?: 'memory' | 'history';
      } | null = null;
      const mKey = memoryOn ? merchantKey(g._min.parsedDescription) : null;
      const remembered = mKey ? memory.get(`${dir}|${mKey}`) : undefined;
      if (remembered) {
        suggestion = {
          categoryId: remembered,
          matches: tally?.get(remembered) ?? 0,
          source: 'memory',
        };
      } else if (tally) {
        const best = [...tally.entries()]
          .filter(([cid]) => {
            const type = catById.get(cid)?.type;
            return type !== undefined && categoryAcceptsDirection(type, dir);
          })
          .sort((a, b) => b[1] - a[1])[0];
        if (best) {
          suggestion = { categoryId: best[0], matches: best[1] };
          if (memoryOn) suggestion.source = 'history';
        }
      }
      return {
        key,
        direction: dir,
        label: g._min.parsedDescription ?? 'No description',
        rowCount: count,
        totalMinor: Number(g._sum.parsedAmountMinor ?? 0n),
        state,
        categoryId: state === 'assigned' ? g._min.parsedCategoryId : null,
        suggestion,
      };
    });
    all.sort(
      (a, b) => b.rowCount - a.rowCount || a.label.localeCompare(b.label),
    );

    const rowsTotal = all.reduce((a, g) => a + g.rowCount, 0);
    const assignedRows = await this.prisma.importRow.count({
      where: { ...where, parsedCategoryId: { not: null } },
    });
    return {
      items: all.slice((page - 1) * pageSize, page * pageSize),
      page,
      pageSize,
      total: all.length,
      summary: {
        groups: all.length,
        rows: rowsTotal,
        singleRowGroups: all.filter((g) => g.rowCount === 1).length,
        assignedRows,
        groupsWithSuggestion: all.filter(
          (g) => g.suggestion && g.state === 'none',
        ).length,
        hasHistory: hist.size > 0,
      },
    };
  }

  async assignGroup(userId: string, id: string, dto: AssignGroupDto) {
    const imp = await this.owned(userId, id);
    this.assertOpen(imp);
    if (dto.categoryId)
      await this.checkCategory(userId, dto.categoryId, dto.direction);
    const res = await this.prisma.importRow.updateMany({
      where: {
        importId: imp.id,
        userId,
        similarityGroup: dto.groupKey,
        parsedDirection: dto.direction,
        rowStatus: { in: [...LIVE] },
      },
      data: { parsedCategoryId: dto.categoryId },
    });
    return { updated: res.count };
  }

  /** Applies every suggestion to groups that have no category yet. */
  async acceptSuggestions(userId: string, id: string) {
    const imp = await this.owned(userId, id);
    this.assertOpen(imp);
    const { items, summary } = await this.groups(userId, id, {
      page: 1,
      pageSize: 100000,
    });
    void summary;
    let updated = 0;
    await this.prisma.$transaction(async (tx) => {
      for (const g of items) {
        if (g.state !== 'none' || !g.suggestion) continue;
        const r = await tx.importRow.updateMany({
          where: {
            importId: imp.id,
            userId,
            similarityGroup: g.key,
            parsedDirection: g.direction,
            rowStatus: { in: [...LIVE] },
          },
          data: { parsedCategoryId: g.suggestion.categoryId },
        });
        updated += r.count;
      }
    });
    return { updated };
  }
}

export { MAX_DESCRIPTION };
