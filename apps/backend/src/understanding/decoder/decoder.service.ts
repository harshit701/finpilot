import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { liveScope } from '../../transactions/scope';
import { ContentService } from '../content/content.service';
import { EducationService } from '../education/education.service';
import { FiguresService } from '../figures.service';
import { statementCodes } from './codes';

@Injectable()
export class DecoderService {
  private readonly log = new Logger(DecoderService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly content: ContentService,
    private readonly figures: FiguresService,
    private readonly education: EducationService,
  ) {}

  /**
   * What the codes on one of the person's own entries mean. Another person's
   * entry is not found (Story 1.7). Reading an explanation is recorded like
   * any other Learn read.
   */
  async forEntry(userId: string, transactionId: string) {
    const row = await this.prisma.transaction.findFirst({
      where: { ...liveScope(userId), id: transactionId },
      select: { note: true },
    });
    if (!row) throw new NotFoundException('Transaction not found.');

    const found = statementCodes(row.note);
    const vars = await this.figures.gather(userId);
    const items: {
      code: string;
      contentKey: string;
      version: number;
      title: string;
      paragraphs: string[];
    }[] = [];
    for (const k of found.known) {
      const resolved = await this.content.resolve(k.contentKey, vars);
      if (!resolved) continue;
      await this.education.recordShown(
        userId,
        resolved.contentKey,
        resolved.version,
      );
      items.push({
        code: k.code,
        contentKey: resolved.contentKey,
        version: resolved.version,
        title: resolved.title,
        paragraphs: resolved.paragraphs,
      });
    }
    for (const code of found.unknown) await this.logUnknown(code);
    return { items, unknownCodes: found.unknown };
  }

  /** The code alone is kept, with a count, so the owner can write an entry for it. */
  private async logUnknown(code: string) {
    const now = new Date();
    await this.prisma.decoderUnknownCode.upsert({
      where: { code },
      create: { code, firstSeenAt: now, lastSeenAt: now },
      update: { seenCount: { increment: 1 }, lastSeenAt: now },
    });
    this.log.log({ event: 'decoder_unknown_code', code });
  }
}
