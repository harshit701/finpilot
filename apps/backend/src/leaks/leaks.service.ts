import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { liveScope } from '../transactions/scope';
import {
  addDays,
  fromDateOnly,
  toDateOnly,
  todayInIST,
} from '../common/calendar';
import { findLeaks, LOOKBACK_DAYS } from './leaks';

@Injectable()
export class LeaksService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The panel's lines, only when present, each with the entries behind it.
   * A line the person hid stays hidden. Hiding is stored as an observation
   * dismissal with a "leak." key, so export and account deletion already
   * cover it.
   */
  async list(userId: string) {
    const to = todayInIST();
    const from = addDays(to, -LOOKBACK_DAYS + 1);
    const [rows, hidden] = await Promise.all([
      this.prisma.transaction.findMany({
        where: {
          ...liveScope(userId),
          direction: 'EXPENSE',
          txnDate: { gte: toDateOnly(from), lte: toDateOnly(to) },
        },
        orderBy: [{ txnDate: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          txnDate: true,
          amountMinor: true,
          direction: true,
          note: true,
          merchantKey: true,
        },
      }),
      this.prisma.observationDismissal.findMany({
        where: { userId, observationKey: { startsWith: 'leak.' } },
        select: { observationKey: true },
      }),
    ]);
    const entries = rows.map((r) => ({
      id: r.id,
      date: fromDateOnly(r.txnDate),
      amountMinor: Number(r.amountMinor),
      direction: r.direction,
      note: r.note,
      merchantKey: r.merchantKey,
    }));
    const byId = new Map(entries.map((e) => [e.id, e]));
    const hide = new Set(hidden.map((h) => h.observationKey));
    const items = findLeaks(entries, { from, to })
      .filter((l) => !hide.has(l.key))
      .map((l) => ({
        ...l,
        entries: l.entryIds.map((id) => {
          const e = byId.get(id)!;
          return { id, date: e.date, amountMinor: e.amountMinor, note: e.note };
        }),
      }));
    return { items };
  }

  async hide(userId: string, key: string) {
    await this.prisma.observationDismissal.upsert({
      where: { userId_observationKey: { userId, observationKey: key } },
      create: { userId, observationKey: key },
      update: { dismissedAt: new Date() },
    });
  }
}
