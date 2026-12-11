import { createHash } from 'node:crypto';
import { Grid, Notice } from './grid';
import { readAmount } from './amount';
import { DateFormat, inferDateFormat, readDate } from './dates';

export type AmountMode = 'signed' | 'split' | 'indicator';
export type Confidence = 'high' | 'medium' | 'low';

/** The confirmed role of each column, as column indexes into the header. */
export interface ColumnMapping {
  date: number | null;
  description: number | null;
  amountMode: AmountMode;
  /** Signed or indicator mode: the single amount column. */
  amount: number | null;
  /** Split mode: money out and money in as separate columns. */
  debit: number | null;
  credit: number | null;
  /** Indicator mode: the column saying whether a row is out or in. */
  indicator: number | null;
  /** Signed mode: what a minus sign means. Most statements use "out". */
  negativeMeans: 'out' | 'in';
  dateFormat: DateFormat | null;
  /** Optional bank reference, used only as supporting evidence. */
  reference: number | null;
}

export interface RoleGuess {
  column: number;
  confidence: Confidence;
}

export interface Detection {
  headerRow: number;
  headers: string[];
  /** Headers made unique and non-empty, for showing to a person. */
  displayHeaders: string[];
  roles: {
    date?: RoleGuess;
    description?: RoleGuess;
    amount?: RoleGuess;
    debit?: RoleGuess;
    credit?: RoleGuess;
    indicator?: RoleGuess;
    reference?: RoleGuess;
  };
  amountMode: AmountMode;
  dateFormat: DateFormat | null;
  dateAmbiguous: boolean;
  dateCandidates: { format: DateFormat; parsed: number }[];
  dateConfidence: Confidence | 'none';
  /** Plain-language findings: what is missing or unclear. */
  findings: { code: string; message: string }[];
  dataRowCount: number;
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** A hash of the header row's shape: names and order, nothing else. */
export function fingerprintOf(headers: string[]): string {
  return createHash('sha256')
    .update(JSON.stringify(headers.map(norm)))
    .digest('hex');
}

function columnLetter(i: number): string {
  let n = i + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Unique, non-empty labels, so duplicate or blank headings never collide. */
export function displayHeaders(headers: string[]): string[] {
  const seen = new Map<string, number>();
  return headers.map((h, i) => {
    const base = h.trim() === '' ? `Column ${columnLetter(i)}` : h.trim();
    const n = (seen.get(norm(base)) ?? 0) + 1;
    seen.set(norm(base), n);
    return n === 1 ? base : `${base} (${n})`;
  });
}

const looksNumeric = (c: string) => readAmount(c).ok;
const looksDate = (c: string) =>
  (['YMD', 'DMY', 'MDY', 'DMY_TEXT', 'MDY_TEXT', 'YYYYMMDD'] as const).some(
    (f) => readDate(c, f) !== null,
  );

/**
 * The heading row is the first row whose cells are almost all words and which
 * is followed by a row that contains figures or a date. Lines above it (bank
 * name, account number, period) are preamble and are skipped.
 */
export function findHeaderRow(rows: string[][]): number {
  const limit = Math.min(rows.length, 40);
  for (let i = 0; i < limit; i++) {
    const cells = rows[i].filter((c) => c !== '');
    if (cells.length < 2) continue;
    const words = cells.filter((c) => !looksNumeric(c) && !looksDate(c));
    if (words.length < cells.length * 0.8) continue;
    // Look ahead for a data-like row.
    for (let j = i + 1; j < Math.min(rows.length, i + 4); j++) {
      const next = rows[j].filter((c) => c !== '');
      if (next.length < 2) continue;
      if (next.some((c) => looksNumeric(c) || looksDate(c))) return i;
      break;
    }
  }
  // No data-like row follows any heading: fall back to the first row that
  // looks like headings, so a headings-only file is recognised as such.
  for (let i = 0; i < limit; i++) {
    const cells = rows[i].filter((c) => c !== '');
    if (cells.length >= 2 && cells.every((c) => !looksNumeric(c))) return i;
  }
  return 0;
}

const NAME_RULES: Record<string, RegExp> = {
  date: /\bdate\b|^dt$|\bdt\b/,
  description:
    /narration|description|particulars|details|remarks|payee|merchant|transaction (?:details|remarks)|memo/,
  debit: /debit|withdraw|paid out|money out|outflow|\bdr\b/,
  credit: /credit|deposit|paid in|money in|inflow|\bcr\b/,
  amount: /^amount\b|\bamt\b|^amount$|transaction amount|^value$/,
  indicator:
    /dr\s*\/?\s*cr|cr\s*\/?\s*dr|^type$|txn type|transaction type|indicator|debit.?credit/,
  reference:
    /\bref|chq|cheque|\butr\b|transaction id|txn id|tran id|instrument/,
  balance: /balance|\bbal\b/,
};

const hasName = (header: string, role: keyof typeof NAME_RULES) =>
  NAME_RULES[role].test(norm(header));

function column(rows: string[][], c: number): string[] {
  return rows.map((r) => r[c] ?? '');
}

const ratio = (n: number, of: number) => (of === 0 ? 0 : n / of);

/** Finds the structure of a statement and suggests roles for its columns. */
export function detectStructure(grid: Grid): Detection {
  const headerRow = findHeaderRow(grid.rows);
  const headers = grid.rows[headerRow].map((h) => h.trim());
  const body = grid.rows.slice(headerRow + 1);
  const width = headers.length;
  const findings: Detection['findings'] = [];

  const base: Detection = {
    headerRow,
    headers,
    displayHeaders: displayHeaders(headers),
    roles: {},
    amountMode: 'signed',
    dateFormat: null,
    dateAmbiguous: false,
    dateCandidates: [],
    dateConfidence: 'none',
    findings,
    dataRowCount: body.length,
  };
  if (body.length === 0) {
    findings.push({
      code: 'no_data_rows',
      message:
        'This file has column headings but no transaction rows below them.',
    });
    return base;
  }

  // Per-column facts from the whole column, not the first row.
  const stats = headers.map((h, c) => {
    const cells = column(body, c).filter((v) => v !== '');
    const dates = inferDateFormat(cells);
    const dateRatio = ratio(dates.candidates[0]?.parsed ?? 0, cells.length);
    const numericRatio = ratio(cells.filter(looksNumeric).length, cells.length);
    const avgLen = cells.length
      ? cells.reduce((a, v) => a + v.length, 0) / cells.length
      : 0;
    return { c, h, cells, dates, dateRatio, numericRatio, avgLen };
  });

  const taken = new Set<number>();
  const pick = (c: number) => {
    taken.add(c);
    return c;
  };

  // Date: a column that reads as dates, preferring one named as a date and
  // a transaction date over a value date.
  const dateCols = stats.filter(
    (s) => s.cells.length > 0 && s.dateRatio >= 0.8 && !hasName(s.h, 'balance'),
  );
  dateCols.sort((a, b) => {
    const score = (s: (typeof stats)[number]) =>
      (hasName(s.h, 'date') ? 10 : 0) +
      (/txn|transaction|posting|post/.test(norm(s.h)) ? 3 : 0) -
      (/value/.test(norm(s.h)) ? 2 : 0);
    return score(b) - score(a) || a.c - b.c;
  });
  const dateStat = dateCols[0];
  if (dateStat) {
    const named = hasName(dateStat.h, 'date');
    base.roles.date = {
      column: pick(dateStat.c),
      confidence: named && dateStat.dateRatio >= 0.98 ? 'high' : 'medium',
    };
    base.dateFormat = dateStat.dates.format;
    base.dateAmbiguous = dateStat.dates.ambiguous;
    base.dateCandidates = dateStat.dates.candidates;
    base.dateConfidence = dateStat.dates.confidence;
  } else {
    findings.push({
      code: 'no_date_column',
      message:
        'No column in this file reads as dates. Check that the file is a statement with a date for each row.',
    });
  }

  // Money columns, by heading and then by what the cells hold.
  const open = (s: (typeof stats)[number]) =>
    !taken.has(s.c) && !hasName(s.h, 'balance');
  const numeric = stats.filter((s) => open(s) && s.numericRatio >= 0.6);
  const find = (role: 'debit' | 'credit' | 'amount' | 'indicator') =>
    numeric.find((s) => hasName(s.h, role)) ??
    (role === 'indicator'
      ? stats.find((s) => open(s) && hasName(s.h, 'indicator'))
      : undefined);

  const debit = find('debit');
  const credit = find('credit');
  const amount = find('amount');
  const indicatorCol = stats.find(
    (s) =>
      open(s) &&
      hasName(s.h, 'indicator') &&
      s.cells.length > 0 &&
      new Set(s.cells.map((v) => v.toLowerCase())).size <= 6,
  );

  if (debit || credit) {
    base.amountMode = 'split';
    if (debit) base.roles.debit = { column: pick(debit.c), confidence: 'high' };
    if (credit) {
      base.roles.credit = { column: pick(credit.c), confidence: 'high' };
    }
  } else if (amount && indicatorCol) {
    base.amountMode = 'indicator';
    base.roles.amount = { column: pick(amount.c), confidence: 'high' };
    base.roles.indicator = {
      column: pick(indicatorCol.c),
      confidence: 'medium',
    };
  } else if (amount) {
    base.amountMode = 'signed';
    base.roles.amount = { column: pick(amount.c), confidence: 'high' };
  } else {
    // No heading says "amount": use the only remaining numeric column.
    const rest = numeric.filter(open);
    if (rest.length === 1) {
      base.amountMode = 'signed';
      base.roles.amount = { column: pick(rest[0].c), confidence: 'low' };
    } else if (rest.length >= 2) {
      // Two money-like columns with no headings to tell them apart: ask,
      // rather than guess which is which.
      findings.push({
        code: 'amount_unclear',
        message:
          'Several columns hold figures and none is labelled as an amount, so please choose which column holds the amounts.',
      });
    }
  }
  if (!base.roles.amount && !base.roles.debit && !base.roles.credit) {
    if (!findings.some((f) => f.code === 'amount_unclear')) {
      findings.push({
        code: 'no_amount_column',
        message: 'No column in this file reads as an amount.',
      });
    }
  }

  // Description: a heading that says so, else the widest text column left.
  const textual = stats.filter(
    (s) =>
      open(s) &&
      s.cells.length > 0 &&
      s.numericRatio < 0.5 &&
      s.dateRatio < 0.5,
  );
  const named = textual.find((s) => hasName(s.h, 'description'));
  const description =
    named ?? [...textual].sort((a, b) => b.avgLen - a.avgLen)[0];
  if (description) {
    base.roles.description = {
      column: pick(description.c),
      confidence: named ? 'high' : 'low',
    };
  } else {
    findings.push({
      code: 'no_description_column',
      message: 'No column in this file reads as a description.',
    });
  }

  const reference = stats.find((s) => open(s) && hasName(s.h, 'reference'));
  if (reference) {
    base.roles.reference = { column: reference.c, confidence: 'medium' };
  }

  if (width < 2) {
    findings.push({
      code: 'one_column',
      message:
        'Only one usable column was found. A statement needs at least a date, a description and an amount.',
    });
  }
  return base;
}

/** The mapping a detection suggests, with any unconfirmed role left empty. */
export function suggestedMapping(d: Detection): ColumnMapping {
  return {
    date: d.roles.date?.column ?? null,
    description: d.roles.description?.column ?? null,
    amountMode: d.amountMode,
    amount: d.roles.amount?.column ?? null,
    debit: d.roles.debit?.column ?? null,
    credit: d.roles.credit?.column ?? null,
    indicator: d.roles.indicator?.column ?? null,
    negativeMeans: 'out',
    dateFormat: d.dateFormat,
    reference: d.roles.reference?.column ?? null,
  };
}

export interface MappingProblem {
  field: string;
  message: string;
}

/**
 * What stops a mapping from being confirmed. Each message names the role that
 * is missing, so the person is never told only "invalid".
 */
export function checkMapping(
  m: ColumnMapping,
  headers: string[],
): MappingProblem[] {
  const out: MappingProblem[] = [];
  const names = displayHeaders(headers);
  const used = new Map<number, string>();
  const claim = (role: string, label: string, col: number | null) => {
    if (col === null) return;
    if (col < 0 || col >= headers.length) {
      out.push({
        field: role,
        message: `${label} points at a column that is not in this file.`,
      });
      return;
    }
    const other = used.get(col);
    if (other) {
      out.push({
        field: role,
        message: `"${names[col]}" cannot be both ${other} and ${label.toLowerCase()}. Each column can have one role.`,
      });
    } else used.set(col, label.toLowerCase());
  };

  if (m.date === null) {
    out.push({
      field: 'date',
      message: 'Choose the column that holds the date.',
    });
  }
  if (m.description === null) {
    out.push({
      field: 'description',
      message: 'Choose the column that holds the description.',
    });
  }
  if (m.amountMode === 'split') {
    if (m.debit === null && m.credit === null) {
      out.push({
        field: 'debit',
        message: 'Choose the column for money out, money in, or both.',
      });
    }
  } else if (m.amount === null) {
    out.push({
      field: 'amount',
      message: 'Choose the column that holds the amount.',
    });
  }
  if (m.amountMode === 'indicator' && m.indicator === null) {
    out.push({
      field: 'indicator',
      message:
        'Choose the column that says whether each row is money out or money in.',
    });
  }
  if (m.dateFormat === null) {
    out.push({
      field: 'dateFormat',
      message: 'Choose how the dates in this file are written.',
    });
  }

  claim('date', 'The date', m.date);
  claim('description', 'The description', m.description);
  if (m.amountMode === 'split') {
    claim('debit', 'Money out', m.debit);
    claim('credit', 'Money in', m.credit);
  } else {
    claim('amount', 'The amount', m.amount);
    if (m.amountMode === 'indicator') {
      claim('indicator', 'The direction marker', m.indicator);
    }
  }
  claim('reference', 'The reference', m.reference);
  return out;
}

export function noticesFor(grid: Grid, d: Detection): Notice[] {
  const out: Notice[] = [...grid.notices];
  const headerSheetRow = grid.sourceRows[d.headerRow];
  const mergedNearHeader = grid.merges.filter(
    (r) => r.r1 <= headerSheetRow + 1 && r.r2 >= headerSheetRow - 1,
  );
  if (grid.merges.length > 0) {
    out.push({
      code: mergedNearHeader.length ? 'merged_header' : 'merged_cells',
      message: mergedNearHeader.length
        ? 'This sheet has merged cells around its column headings, so check that each heading sits above the right column.'
        : 'This sheet has merged cells. A merged cell is read as one value in its top-left corner.',
    });
  }
  const next = grid.rows[d.headerRow + 1];
  const after = grid.rows[d.headerRow + 2];
  if (
    next &&
    after &&
    next.filter((c) => c !== '').length >= 2 &&
    next.every((c) => c === '' || (!looksNumeric(c) && !looksDate(c))) &&
    after.some((c) => looksNumeric(c) || looksDate(c))
  ) {
    out.push({
      code: 'multi_row_header',
      message:
        'The headings may run over two rows. The first row was used, so check the column names below.',
    });
  }
  if (d.displayHeaders.some((h, i) => h !== d.headers[i])) {
    out.push({
      code: 'duplicate_headings',
      message:
        'Some columns share a heading or have none. They have been numbered so they can be told apart.',
    });
  }
  return out;
}
