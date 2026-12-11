import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/prisma/client';
import type { Import } from '../generated/prisma/client';
import { fromDateOnly, toDateOnly } from '../common/calendar';
import { FileProblem, Grid, IMPORT_LIMITS, Notice } from './parsing/grid';
import { readStatementFile } from './parsing/file-reader';
import {
  ColumnMapping,
  Detection,
  checkMapping,
  detectStructure,
  fingerprintOf,
  noticesFor,
  suggestedMapping,
} from './parsing/structure';
import { mappingFits } from './parsing/mapping-fit';
import { readRow } from './parsing/row-reader';
import { DATE_FORMAT_LABELS, DateFormat } from './parsing/dates';
import { MappingDto } from './dto/mapping.dto';

const UNFINISHED = ['UPLOADED', 'MAPPED', 'PREVIEWED'] as const;
const SAMPLE_ROWS = 8;
const INSERT_CHUNK = 1000;

/** What detection found, stored with the session so it can be resumed. */
interface StoredDetection extends Detection {
  suggestedMapping: ColumnMapping;
  savedMapping: 'none' | 'applied' | 'stale';
  savedMappingNote: string | null;
}

export interface ImportView {
  id: string;
  fileName: string;
  fileFormat: string;
  status: Import['status'];
  rowCount: number;
  uploadedAt: Date;
  committedAt: Date | null;
  reversedAt: Date | null;
  dateRange: { from: string; to: string } | null;
  headers: string[];
  notices: Notice[];
  detection: {
    roles: Detection['roles'];
    amountMode: Detection['amountMode'];
    dateFormat: DateFormat | null;
    dateAmbiguous: boolean;
    dateOptions: { format: DateFormat; label: string; parsed: number }[];
    dateConfidence: Detection['dateConfidence'];
    findings: Detection['findings'];
    savedMapping: StoredDetection['savedMapping'];
    savedMappingNote: string | null;
  };
  suggestedMapping: ColumnMapping;
  /** The mapping the person confirmed, or null before they have. */
  mapping: ColumnMapping | null;
  sampleRows: string[][];
}

/** A file name safe to store and show: no path, no control characters. */
function cleanFileName(raw: string): string {
  // Multer decodes names as latin1; browsers send UTF-8.
  let name = raw;
  try {
    name = Buffer.from(raw, 'latin1').toString('utf8');
    if (name.includes('�')) name = raw;
  } catch {
    name = raw;
  }
  const base = name.split(/[\\/]/).pop() ?? '';
  // Control characters (below space, and delete) never belong in a name.
  name = [...base]
    .filter((ch) => ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) !== 127)
    .join('')
    .trim();
  return (name || 'statement').slice(0, 120);
}

@Injectable()
export class ImportsService {
  constructor(private readonly prisma: PrismaService) {}

  limits() {
    return {
      maxFileBytes: IMPORT_LIMITS.maxFileBytes,
      maxFileLabel: `${IMPORT_LIMITS.maxFileBytes / 1024 / 1024} MB`,
      maxDataRows: IMPORT_LIMITS.maxDataRows,
      maxUnfinished: IMPORT_LIMITS.maxUnfinished,
      formats: ['CSV', 'XLSX'],
    };
  }

  /** Every read of an import goes through here, scoped to its owner. */
  async findOwned(userId: string, id: string): Promise<Import> {
    const row = await this.prisma.import.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundException('Import not found.');
    return row;
  }

  private async view(row: Import, withSamples: boolean): Promise<ImportView> {
    const det = row.detection as unknown as StoredDetection;
    const samples = withSamples
      ? await this.prisma.importRow.findMany({
          where: { importId: row.id, userId: row.userId },
          orderBy: { position: 'asc' },
          take: SAMPLE_ROWS,
          select: { rawData: true },
        })
      : [];
    return {
      id: row.id,
      fileName: row.fileName,
      fileFormat: row.fileFormat,
      status: row.status,
      rowCount: row.rowCount,
      uploadedAt: row.uploadedAt,
      committedAt: row.committedAt,
      reversedAt: row.reversedAt,
      dateRange:
        row.dateRangeStart && row.dateRangeEnd
          ? {
              from: fromDateOnly(row.dateRangeStart),
              to: fromDateOnly(row.dateRangeEnd),
            }
          : null,
      headers: det.displayHeaders,
      notices: row.notices as unknown as Notice[],
      detection: {
        roles: det.roles,
        amountMode: det.amountMode,
        dateFormat: det.dateFormat,
        dateAmbiguous: det.dateAmbiguous,
        dateOptions: det.dateCandidates.map((c) => ({
          format: c.format,
          label: DATE_FORMAT_LABELS[c.format],
          parsed: c.parsed,
        })),
        dateConfidence: det.dateConfidence,
        findings: det.findings,
        savedMapping: det.savedMapping,
        savedMappingNote: det.savedMappingNote,
      },
      suggestedMapping: det.suggestedMapping,
      mapping: (row.columnMapping as unknown as ColumnMapping | null) ?? null,
      sampleRows: samples.map((s) => s.rawData as unknown as string[]),
    };
  }

  async upload(userId: string, file: Express.Multer.File | undefined) {
    if (!file) {
      throw new BadRequestException('Choose a CSV or XLSX file to upload.');
    }
    const unfinished = await this.prisma.import.count({
      where: { userId, status: { in: [...UNFINISHED] } },
    });
    if (unfinished >= IMPORT_LIMITS.maxUnfinished) {
      throw new ConflictException(
        `You have ${unfinished} imports that are not finished. Finish or discard one before starting another.`,
      );
    }

    let grid: Grid;
    try {
      grid = readStatementFile(file.buffer, file.originalname ?? '');
    } catch (err) {
      if (err instanceof FileProblem) {
        if (err.code === 'too_large') {
          throw new PayloadTooLargeException(err.message);
        }
        throw new BadRequestException(err.message);
      }
      throw err;
    }

    const detection = detectStructure(grid);
    if (detection.headers.length < 2) {
      throw new BadRequestException(
        'Only one column was found in this file. A statement needs at least a date, a description and an amount in separate columns.',
      );
    }
    const body = grid.rows.slice(detection.headerRow + 1);
    if (body.length > IMPORT_LIMITS.maxDataRows) {
      throw new BadRequestException(
        `This file has more than ${IMPORT_LIMITS.maxDataRows.toLocaleString('en-IN')} rows. Split it into smaller files, for example one per quarter, and import them one at a time.`,
      );
    }

    const fingerprint = fingerprintOf(detection.headers);
    const notices = noticesFor(grid, detection);
    if (body.length === 0) {
      notices.push({
        code: 'no_data_rows',
        message:
          'This file has column headings but no transaction rows below them.',
      });
    }

    // Remembered mapping for this heading layout (Story 5.3).
    let suggestion = suggestedMapping(detection);
    let savedMapping: StoredDetection['savedMapping'] = 'none';
    let savedMappingNote: string | null = null;
    const saved = await this.prisma.savedMapping.findFirst({
      where: { userId, sourceFingerprint: fingerprint },
    });
    if (saved) {
      const m = saved.mapping as unknown as ColumnMapping;
      const fit = mappingFits(body, m);
      const problems = checkMapping(m, detection.headers);
      if (fit.fits && problems.length === 0) {
        suggestion = m;
        savedMapping = 'applied';
        savedMappingNote =
          'The columns were matched the way you set them up last time. Check them and continue.';
      } else {
        savedMapping = 'stale';
        savedMappingNote = `A saved setup for this layout was not applied. ${fit.reason ?? 'It no longer fits this file.'} The columns below are new suggestions.`;
      }
    }

    const stored: StoredDetection = {
      ...detection,
      suggestedMapping: suggestion,
      savedMapping,
      savedMappingNote,
    };

    const created = await this.prisma.$transaction(
      async (tx) => {
        const imp = await tx.import.create({
          data: {
            userId,
            fileName: cleanFileName(file.originalname ?? ''),
            fileFormat: grid.format,
            headers: detection.headers,
            notices: notices as unknown as Prisma.InputJsonValue,
            sourceFingerprint: fingerprint,
            detection: stored as unknown as Prisma.InputJsonValue,
            rowCount: body.length,
          },
        });
        for (let i = 0; i < body.length; i += INSERT_CHUNK) {
          await tx.importRow.createMany({
            data: body.slice(i, i + INSERT_CHUNK).map((cells, k) => ({
              importId: imp.id,
              userId,
              position: i + k + 1,
              sourceRow: grid.sourceRows[detection.headerRow + 1 + i + k],
              rawData: cells,
            })),
          });
        }
        return imp;
      },
      { timeout: 60_000 },
    );
    return this.view(created, true);
  }

  async list(userId: string) {
    const rows = await this.prisma.import.findMany({
      where: { userId },
      orderBy: { uploadedAt: 'desc' },
      take: 100,
    });
    return {
      items: await Promise.all(rows.map((r) => this.view(r, false))),
    };
  }

  async get(userId: string, id: string) {
    return this.view(await this.findOwned(userId, id), true);
  }

  /** Discards an unfinished import and its staged rows. */
  async discard(userId: string, id: string) {
    const row = await this.findOwned(userId, id);
    if (row.status === 'COMMITTED' || row.status === 'REVERSED') {
      throw new ConflictException(
        'This import has already been added to your entries, so it cannot be discarded.',
      );
    }
    await this.prisma.import.deleteMany({ where: { id, userId } });
    return { discarded: true as const };
  }

  private assertEditable(row: Import) {
    if (row.status === 'COMMITTED' || row.status === 'REVERSED') {
      throw new ConflictException(
        'This import has already been added, so its columns can no longer be changed.',
      );
    }
  }

  private toMapping(dto: MappingDto): ColumnMapping {
    return {
      date: dto.date ?? null,
      description: dto.description ?? null,
      amountMode: dto.amountMode,
      amount: dto.amount ?? null,
      debit: dto.debit ?? null,
      credit: dto.credit ?? null,
      indicator: dto.indicator ?? null,
      negativeMeans: dto.negativeMeans,
      dateFormat: dto.dateFormat ?? null,
      reference: dto.reference ?? null,
    };
  }

  /**
   * Shows how the first rows would read with a mapping, plus how many rows in
   * the whole file read cleanly. Nothing is saved.
   */
  async previewMapping(userId: string, id: string, dto: MappingDto) {
    const imp = await this.findOwned(userId, id);
    const mapping = this.toMapping(dto);
    const problems = checkMapping(mapping, imp.headers as unknown as string[]);
    const rows = await this.prisma.importRow.findMany({
      where: { importId: imp.id, userId },
      orderBy: { position: 'asc' },
      select: { rawData: true },
    });

    // Rows can only be read once the roles needed to read them are chosen.
    const readable = mapping.dateFormat !== null;
    let dateProblems = 0;
    let amountProblems = 0;
    let readableRows = 0;
    const samples: {
      cells: string[];
      date: string | null;
      amountMinor: number | null;
      direction: 'EXPENSE' | 'INCOME' | null;
      description: string | null;
      problems: string[];
    }[] = [];

    if (readable) {
      rows.forEach((r, i) => {
        const cells = r.rawData as unknown as string[];
        const read = readRow(cells, mapping);
        const dateBad = read.problems.some(
          (p) => p.code === 'bad_date' || p.code === 'no_date',
        );
        const amountBad = read.problems.some(
          (p) => p.code !== 'bad_date' && p.code !== 'no_date',
        );
        if (dateBad) dateProblems++;
        if (amountBad) amountProblems++;
        if (!dateBad && !amountBad) readableRows++;
        if (i < SAMPLE_ROWS) {
          samples.push({
            cells,
            date: read.date,
            amountMinor: read.amountMinor,
            direction: read.direction,
            description: read.description,
            problems: read.problems.map((p) => p.message),
          });
        }
      });
    }

    return {
      problems,
      canConfirm: problems.length === 0,
      totals: {
        rows: rows.length,
        readable: readableRows,
        dateProblems,
        amountProblems,
      },
      samples,
    };
  }

  /**
   * Confirms the column mapping: reads every row into the staging table and
   * remembers the mapping for this heading layout. Still nothing is written
   * to transactions.
   */
  async confirmMapping(userId: string, id: string, dto: MappingDto) {
    const imp = await this.findOwned(userId, id);
    this.assertEditable(imp);
    const mapping = this.toMapping(dto);
    const problems = checkMapping(mapping, imp.headers as unknown as string[]);
    if (problems.length > 0) {
      throw new BadRequestException(problems.map((p) => p.message));
    }

    await this.prisma.$transaction(
      async (tx) => {
        await this.stageRows(tx, imp, mapping);
        await tx.savedMapping.upsert({
          where: {
            userId_sourceFingerprint: {
              userId,
              sourceFingerprint: imp.sourceFingerprint,
            },
          },
          create: {
            userId,
            sourceFingerprint: imp.sourceFingerprint,
            mapping: mapping as unknown as Prisma.InputJsonValue,
          },
          update: { mapping: mapping as unknown as Prisma.InputJsonValue },
        });
      },
      { timeout: 60_000 },
    );
    return this.view(await this.findOwned(userId, id), true);
  }

  /**
   * Reads every raw row through the mapping and writes the parsed values and a
   * status to the staging table. Re-running it (after the mapping changes)
   * re-reads every row from the original cells.
   */
  private async stageRows(
    tx: Prisma.TransactionClient,
    imp: Import,
    mapping: ColumnMapping,
  ) {
    const rows = await tx.importRow.findMany({
      where: { importId: imp.id, userId: imp.userId },
      orderBy: { position: 'asc' },
      select: { id: true, rawData: true },
    });

    const ids: string[] = [];
    const dates: (string | null)[] = [];
    const amounts: (string | null)[] = [];
    const dirs: (string | null)[] = [];
    const descs: (string | null)[] = [];
    const statuses: string[] = [];
    const reasons: (string | null)[] = [];
    let from: string | null = null;
    let to: string | null = null;

    for (const r of rows) {
      const read = readRow(r.rawData as unknown as string[], mapping);
      const unusable = read.problems.find((p) => p.severity === 'unusable');
      const attention = read.problems.find((p) => p.severity === 'attention');
      ids.push(r.id);
      dates.push(read.date);
      amounts.push(read.amountMinor === null ? null : String(read.amountMinor));
      dirs.push(read.direction);
      descs.push(read.description);
      statuses.push(
        unusable ? 'UNUSABLE' : attention ? 'NEEDS_ATTENTION' : 'READY',
      );
      reasons.push((unusable ?? attention)?.message ?? null);
      if (read.date) {
        if (from === null || read.date < from) from = read.date;
        if (to === null || read.date > to) to = read.date;
      }
    }

    // One statement for every row, not one per row.
    for (let i = 0; i < ids.length; i += 2000) {
      const s = (a: unknown[]) => a.slice(i, i + 2000);
      await tx.$executeRaw`
        UPDATE "import_rows" AS r SET
          "parsed_date" = v.d::date,
          "parsed_amount_minor" = v.a::bigint,
          "parsed_direction" = v.dir::"TransactionDirection",
          "parsed_description" = v.descr,
          "row_status" = v.st::"ImportRowStatus",
          "problem_reason" = v.reason
        FROM unnest(
          ${s(ids)}::text[], ${s(dates)}::text[], ${s(amounts)}::text[],
          ${s(dirs)}::text[], ${s(descs)}::text[], ${s(statuses)}::text[],
          ${s(reasons)}::text[]
        ) AS v(id, d, a, dir, descr, st, reason)
        WHERE r."id" = v.id
          AND r."import_id" = ${imp.id}
          AND r."user_id" = ${imp.userId}`;
    }

    await tx.import.update({
      where: { id: imp.id },
      data: {
        status: 'MAPPED',
        columnMapping: mapping as unknown as Prisma.InputJsonValue,
        dateRangeStart: from ? toDateOnly(from) : null,
        dateRangeEnd: to ? toDateOnly(to) : null,
      },
    });
  }
}
