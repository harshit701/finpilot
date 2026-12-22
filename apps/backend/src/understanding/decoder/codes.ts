/**
 * Story 12.3: which statement codes a narration carries, through a written
 * table (no model). Each pattern maps one code to one decoder entry.
 */
interface CodeRow {
  code: string;
  contentKey: string;
  pattern: RegExp;
}

export const CODE_TABLE: readonly CodeRow[] = [
  { code: 'NACH', contentKey: 'decoder.auto_debit', pattern: /\bNACH\b/ },
  { code: 'ACH', contentKey: 'decoder.auto_debit', pattern: /\bACH\b/ },
  { code: 'ECS', contentKey: 'decoder.auto_debit', pattern: /\bECS\b/ },
  { code: 'NEFT', contentKey: 'decoder.neft', pattern: /\bNEFT\b/ },
  { code: 'RTGS', contentKey: 'decoder.rtgs', pattern: /\bRTGS\b/ },
  { code: 'IMPS', contentKey: 'decoder.imps', pattern: /\bIMPS\b/ },
  { code: 'UPI', contentKey: 'decoder.upi', pattern: /\bUPI\b/ },
  { code: 'POS', contentKey: 'decoder.pos', pattern: /\bPOS\b/ },
  {
    code: 'ATW',
    contentKey: 'decoder.atm',
    pattern: /\b(ATW|NWD|ATM WDL|ATM)\b/,
  },
  {
    code: 'INT.PD',
    contentKey: 'decoder.interest',
    pattern: /\bINT\.? ?(PD|CR|PAID)\b|\bCREDIT INTEREST\b/,
  },
  { code: 'TDS', contentKey: 'decoder.tds', pattern: /\bTDS\b/ },
  {
    code: 'CHARGES',
    contentKey: 'decoder.bank_charge',
    pattern:
      /\b(SMS ?CHGS?|SMS ?CHARGES?|AMC|CHRGS?|CHGS?|MIN ?BAL|NON[ -]?MAINT\w*|ANNUAL FEE|SERVICE CHARGES?|CONSOLIDATED CHARGES?)\b/,
  },
  { code: 'GST', contentKey: 'decoder.gst', pattern: /\b(I|C|S)?GST\b/ },
  {
    code: 'CHQ',
    contentKey: 'decoder.cheque',
    pattern: /\b(CHQ|CLG|INWARD CLG|CHEQUE)\b/,
  },
];

/** Codes that are charges, for Story 12.4. */
export const CHARGE_CONTENT_KEYS = new Set(['decoder.bank_charge']);

export interface FoundCodes {
  known: { code: string; contentKey: string }[];
  /**
   * The leading code of a slash narration that the table does not know, e.g.
   * "BIL" in "BIL/ONL/...". Only that token: never an amount, a name or a
   * reference, so it can be logged with no personal data.
   */
  unknown: string[];
}

export function statementCodes(text: string | null | undefined): FoundCodes {
  if (!text) return { known: [], unknown: [] };
  const upper = text.toUpperCase();
  const known: { code: string; contentKey: string }[] = [];
  const seenKeys = new Set<string>();
  for (const row of CODE_TABLE) {
    if (row.pattern.test(upper) && !seenKeys.has(row.contentKey)) {
      known.push({ code: row.code, contentKey: row.contentKey });
      seenKeys.add(row.contentKey);
    }
  }
  const unknown: string[] = [];
  if (known.length === 0 && upper.includes('/')) {
    const head = upper.split('/')[0].trim();
    if (/^[A-Z][A-Z.]{1,4}$/.test(head)) unknown.push(head);
  }
  return { known, unknown };
}

/** Whether "What does this mean?" is offered for an entry. */
export function hasStatementCode(text: string | null | undefined): boolean {
  const f = statementCodes(text);
  return f.known.length > 0 || f.unknown.length > 0;
}
