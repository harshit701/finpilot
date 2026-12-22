/**
 * Story 12.4: money leaks, stated as facts. Pure functions over the person's
 * own entries. Covered here: bank charges in the last 12 months (decoder
 * charge codes, Story 12.3) and possible double charges (same merchant key,
 * same amount, within three days). Not here yet: price rises and yearly
 * payments due, which need the repeating-payment series of Story 12.2.
 */
import { createHash } from 'node:crypto';
import {
  statementCodes,
  CHARGE_CONTENT_KEYS,
} from '../understanding/decoder/codes';
import { merchantKey } from '../merchants/merchant-key';
import { addDays } from '../common/calendar';

export const DOUBLE_CHARGE_DAYS = 3;
export const LOOKBACK_DAYS = 365;

export interface LeakEntry {
  id: string;
  date: string;
  amountMinor: number;
  direction: 'EXPENSE' | 'INCOME';
  note: string | null;
  merchantKey: string | null;
}

export type Leak =
  | {
      key: string;
      kind: 'bank_charges';
      totalMinor: number;
      count: number;
      from: string;
      to: string;
      entryIds: string[];
    }
  | {
      key: string;
      kind: 'possible_double_charge';
      amountMinor: number;
      merchantKey: string;
      entryIds: [string, string];
      dates: [string, string];
    };

const hash = (parts: string[]) =>
  createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 16);

export function isBankCharge(note: string | null): boolean {
  return statementCodes(note).known.some((k) =>
    CHARGE_CONTENT_KEYS.has(k.contentKey),
  );
}

/**
 * Entries are the person's live entries in the window. The key of each line
 * changes when the facts behind it change, so a hidden line stays hidden
 * while a new charge brings the line back.
 */
export function findLeaks(
  entries: LeakEntry[],
  window: { from: string; to: string },
): Leak[] {
  const out: Leak[] = [];
  const outgoing = entries.filter((e) => e.direction === 'EXPENSE');

  const charges = outgoing.filter((e) => isBankCharge(e.note));
  if (charges.length > 0) {
    const ids = charges.map((c) => c.id).sort();
    out.push({
      key: `leak.charges.${hash(ids)}`,
      kind: 'bank_charges',
      totalMinor: charges.reduce((a, c) => a + c.amountMinor, 0),
      count: charges.length,
      from: window.from,
      to: window.to,
      entryIds: ids,
    });
  }

  // Same merchant, same amount, within three days. Each entry pairs once,
  // with its nearest earlier match. Bank charges are left to the line above.
  const keyed = outgoing
    .filter((e) => !isBankCharge(e.note))
    .map((e) => ({ ...e, k: e.merchantKey ?? merchantKey(e.note) }))
    .filter((e): e is typeof e & { k: string } => e.k !== null)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const used = new Set<string>();
  for (let i = 0; i < keyed.length; i++) {
    const b = keyed[i];
    if (used.has(b.id)) continue;
    for (let j = i - 1; j >= 0; j--) {
      const a = keyed[j];
      if (addDays(a.date, DOUBLE_CHARGE_DAYS) < b.date) break;
      if (used.has(a.id)) continue;
      if (a.k === b.k && a.amountMinor === b.amountMinor) {
        used.add(a.id);
        used.add(b.id);
        out.push({
          key: `leak.double.${hash([a.id, b.id])}`,
          kind: 'possible_double_charge',
          amountMinor: a.amountMinor,
          merchantKey: a.k,
          entryIds: [a.id, b.id],
          dates: [a.date, b.date],
        });
        break;
      }
    }
  }
  return out;
}
