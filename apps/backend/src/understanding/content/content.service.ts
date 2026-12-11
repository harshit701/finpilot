import {
  Injectable,
  InternalServerErrorException,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { todayInIST } from '../../common/calendar';
import { CATALOG } from './catalog';
import {
  MissingValueError,
  renderTemplate,
  type TemplateVars,
} from './template';
import { lintTone } from './tone-lint';

export interface ResolvedContent {
  contentKey: string;
  version: number;
  title: string;
  summary: string | null;
  group: string;
  paragraphs: string[];
}

/** Local development fails loudly on missing content; every other environment degrades quietly. */
const isDevelopment = () => process.env.NODE_ENV === 'development';

/**
 * Story 7.1. Resolves wording by stable key from the database, substitutes a
 * person's own figures, and enforces the tone-review gate: a row with no
 * `reviewedAgainstToneAt` is not reachable outside local development.
 */
@Injectable()
export class ContentService implements OnModuleInit {
  private readonly logger = new Logger(ContentService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    try {
      await this.seed();
    } catch (err) {
      // Content already in the database keeps working; a failed seed must
      // never stop the server from starting.
      this.logger.error(`Content seeding failed: ${String(err)}`);
    }
  }

  /**
   * Brings the table up to the catalog without ever overwriting an edit made
   * in the database: only missing keys are inserted, and a key is updated
   * only when the catalog carries a higher (substantive) version. A row is
   * stamped as reviewed only if it passes the tone lint; the human checklist
   * of Story 7.6 remains a separate, recorded step.
   */
  async seed() {
    const existing = await this.prisma.educationContent.findMany({
      select: { contentKey: true, version: true },
    });
    const have = new Map(existing.map((r) => [r.contentKey, r.version]));
    for (const entry of CATALOG) {
      const stored = have.get(entry.key);
      if (stored !== undefined && stored >= entry.version) continue;

      const reviewedAgainstToneAt = lintTone(
        entry.template.replace(/\{\{[^}]*\}\}/g, 'X'),
      ).length
        ? null
        : new Date();
      const data = {
        version: entry.version,
        title: entry.title,
        summary: entry.summary ?? null,
        contentGroup: entry.group,
        sortOrder: entry.sortOrder,
        bodyTemplate: entry.template,
        reviewedAgainstToneAt,
      };
      await this.prisma.educationContent.upsert({
        where: { contentKey: entry.key },
        create: { contentKey: entry.key, ...data },
        update: data,
      });
    }
  }

  /** Rows a person may reach: reviewed ones, or any row in local development. */
  private reachable() {
    return isDevelopment() ? {} : { reviewedAgainstToneAt: { not: null } };
  }

  async listReachable(groups: string[]) {
    return this.prisma.educationContent.findMany({
      where: { ...this.reachable(), contentGroup: { in: groups } },
      orderBy: [{ contentGroup: 'asc' }, { sortOrder: 'asc' }],
    });
  }

  async findReachable(key: string) {
    return this.prisma.educationContent.findFirst({
      where: { contentKey: key, ...this.reachable() },
    });
  }

  /**
   * Resolves one key. Returns null when it cannot be shown (missing or not
   * yet reviewed) so callers drop it rather than show a gap; in local
   * development a missing key throws so the mistake is seen immediately.
   */
  async resolve(
    key: string,
    vars: TemplateVars,
  ): Promise<ResolvedContent | null> {
    const row = await this.findReachable(key);
    if (!row) {
      this.logger.warn(`Content "${key}" is missing or not reviewed.`);
      if (isDevelopment()) {
        throw new InternalServerErrorException(
          `Content "${key}" is missing (development only message).`,
        );
      }
      return null;
    }
    return this.render(row, vars);
  }

  /**
   * Resolves several requests with one query, returned in request order. An
   * entry is null when that key cannot be shown, so callers leave it out.
   */
  async resolveMany(
    requests: { key: string; vars: TemplateVars }[],
  ): Promise<(ResolvedContent | null)[]> {
    const keys = [...new Set(requests.map((r) => r.key))];
    if (keys.length === 0) return [];
    const rows = await this.prisma.educationContent.findMany({
      where: { contentKey: { in: keys }, ...this.reachable() },
    });
    const byKey = new Map(rows.map((r) => [r.contentKey, r]));
    return requests.map((req) => {
      const row = byKey.get(req.key);
      if (!row) {
        this.logger.warn(`Content "${req.key}" is missing or not reviewed.`);
        if (isDevelopment()) {
          throw new InternalServerErrorException(
            `Content "${req.key}" is missing (development only message).`,
          );
        }
        return null;
      }
      return this.render(row, req.vars);
    });
  }

  private render(
    row: {
      contentKey: string;
      version: number;
      title: string;
      summary: string | null;
      contentGroup: string;
      bodyTemplate: string;
    },
    vars: TemplateVars,
  ): ResolvedContent | null {
    let paragraphs: string[];
    try {
      paragraphs = renderTemplate(row.bodyTemplate, vars, {
        strict: isDevelopment(),
        currentYear: todayInIST().slice(0, 4),
      });
    } catch (err) {
      if (err instanceof MissingValueError) {
        throw new InternalServerErrorException(
          `Content "${row.contentKey}" has no value for "${err.placeholder}" (development only message).`,
        );
      }
      throw err;
    }
    if (paragraphs.length === 0) return null;
    return {
      contentKey: row.contentKey,
      version: row.version,
      title: row.title,
      summary: row.summary,
      group: row.contentGroup,
      paragraphs,
    };
  }

  /** The rendered text of a one-paragraph snippet, or null when it cannot be shown. */
  async text(key: string, vars: TemplateVars): Promise<string | null> {
    const r = await this.resolve(key, vars);
    return r ? r.paragraphs.join(' ') : null;
  }
}
