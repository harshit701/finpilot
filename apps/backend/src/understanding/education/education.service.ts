import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ContentService,
  type ResolvedContent,
} from '../content/content.service';
import { FiguresService } from '../figures.service';

/** After this many views of the current version, prompting becomes quieter. */
export const REDUCE_AFTER_VIEWS = 2;
/** Someone away for this long is not treated as though they read it yesterday. */
export const LONG_ABSENCE_DAYS = 90;
const DAY_MS = 86_400_000;

export type Prominence = 'normal' | 'reduced' | 'hidden';
export type ReadState = 'new' | 'updated' | 'seen';

interface Delivery {
  contentVersion: number;
  lastShownAt: Date;
  shownCount: number;
  dismissedAt: Date | null;
}

/**
 * How loudly FinPilot should volunteer a piece of content (Story 7.5). This
 * decides only whether to prompt; deliberate retrieval ignores it entirely.
 * Pure so every branch can be tested without a database.
 */
export function prominenceFor(
  delivery: Delivery | undefined,
  currentVersion: number,
  now: Date,
): Prominence {
  if (!delivery) return 'normal';
  // A substantive revision surfaces normally, whatever happened before.
  if (delivery.contentVersion < currentVersion) return 'normal';
  // A long absence resets the prompting, but not a deliberate dismissal.
  const away = now.getTime() - delivery.lastShownAt.getTime();
  if (delivery.dismissedAt) return 'hidden';
  if (away > LONG_ABSENCE_DAYS * DAY_MS) return 'normal';
  return delivery.shownCount >= REDUCE_AFTER_VIEWS ? 'reduced' : 'normal';
}

export function readStateFor(
  delivery: Delivery | undefined,
  currentVersion: number,
): ReadState {
  if (!delivery) return 'new';
  return delivery.contentVersion < currentVersion ? 'updated' : 'seen';
}

@Injectable()
export class EducationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly content: ContentService,
    private readonly figures: FiguresService,
  ) {}

  /** The Learn listing: reviewed essentials and concepts, with the person's own read marks. */
  async list(userId: string) {
    const [rows, deliveries] = await Promise.all([
      this.content.listReachable(['essentials', 'concepts']),
      this.prisma.educationDelivery.findMany({ where: { userId } }),
    ]);
    const byKey = new Map(deliveries.map((d) => [d.contentKey, d]));
    return {
      items: rows.map((r) => ({
        contentKey: r.contentKey,
        title: r.title,
        summary: r.summary,
        group: r.contentGroup as 'essentials' | 'concepts',
        version: r.version,
        // Only new or revised content is marked; there is no completion state.
        state: readStateFor(byKey.get(r.contentKey), r.version),
      })),
    };
  }

  /**
   * Deliberate retrieval: always answers, whatever the decay state, and
   * records what was shown (key, version, when) for this person only.
   */
  async get(userId: string, key: string): Promise<ResolvedContent> {
    const row = await this.content.findReachable(key);
    if (!row || !['essentials', 'concepts'].includes(row.contentGroup)) {
      throw new NotFoundException('That explanation does not exist.');
    }
    const vars = await this.figures.gather(userId);
    const resolved = await this.content.resolve(key, vars);
    if (!resolved)
      throw new NotFoundException('That explanation does not exist.');
    await this.recordShown(userId, row.contentKey, row.version);
    return resolved;
  }

  async recordShown(userId: string, key: string, version: number) {
    const now = new Date();
    const existing = await this.prisma.educationDelivery.findUnique({
      where: { userId_contentKey: { userId, contentKey: key } },
    });
    if (!existing) {
      await this.prisma.educationDelivery.create({
        data: {
          userId,
          contentKey: key,
          contentVersion: version,
          firstShownAt: now,
          lastShownAt: now,
          shownCount: 1,
        },
      });
      return;
    }
    if (existing.contentVersion < version) {
      // A substantive revision is shown afresh: the count and any dismissal
      // belonged to wording that has since changed.
      await this.prisma.educationDelivery.update({
        where: { userId_contentKey: { userId, contentKey: key } },
        data: {
          contentVersion: version,
          lastShownAt: now,
          shownCount: 1,
          dismissedAt: null,
        },
      });
      return;
    }
    // Reading something again, after dismissing it, is a deliberate act and
    // is received without friction; the dismissal is kept as the person left it.
    await this.prisma.educationDelivery.update({
      where: { userId_contentKey: { userId, contentKey: key } },
      data: { lastShownAt: now, shownCount: { increment: 1 } },
    });
  }

  /** "Stop suggesting this": a stronger signal than viewing. Reading it later still works. */
  async dismiss(userId: string, key: string) {
    const row = await this.content.findReachable(key);
    if (!row || !['essentials', 'concepts'].includes(row.contentGroup)) {
      throw new NotFoundException('That explanation does not exist.');
    }
    const now = new Date();
    await this.prisma.educationDelivery.upsert({
      where: { userId_contentKey: { userId, contentKey: key } },
      create: {
        userId,
        contentKey: key,
        contentVersion: row.version,
        firstShownAt: now,
        lastShownAt: now,
        shownCount: 0,
        dismissedAt: now,
      },
      update: { contentVersion: row.version, dismissedAt: now },
    });
  }

  /** Prompting level per key, for surfaces that volunteer an explanation. */
  async prominence(userId: string, keys: string[]) {
    const [rows, deliveries] = await Promise.all([
      this.content.listReachable(['essentials', 'concepts']),
      this.prisma.educationDelivery.findMany({
        where: { userId, contentKey: { in: keys } },
      }),
    ]);
    const versions = new Map(rows.map((r) => [r.contentKey, r]));
    const byKey = new Map(deliveries.map((d) => [d.contentKey, d]));
    const now = new Date();
    const out = new Map<string, { title: string; prominence: Prominence }>();
    for (const key of keys) {
      const row = versions.get(key);
      if (!row) continue;
      out.set(key, {
        title: row.title,
        prominence: prominenceFor(byKey.get(key), row.version, now),
      });
    }
    return out;
  }
}
