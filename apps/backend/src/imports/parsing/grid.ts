/**
 * Limits on what an uploaded statement may contain. They are stated to the
 * person before upload (GET /imports/limits) and enforced here.
 */
export const IMPORT_LIMITS = {
  maxFileBytes: 5 * 1024 * 1024,
  maxDataRows: 5000,
  maxColumns: 40,
  maxCellChars: 1000,
  /** How many unfinished import sessions one person may hold at once. */
  maxUnfinished: 10,
} as const;

export type FileProblemCode =
  | 'unsupported_type'
  | 'mismatch'
  | 'empty'
  | 'corrupt'
  | 'password_protected'
  | 'too_large'
  | 'too_many_rows'
  | 'too_many_columns'
  | 'no_table';

/** A problem with the file itself, always carrying a message fit to show. */
export class FileProblem extends Error {
  constructor(
    readonly code: FileProblemCode,
    message: string,
  ) {
    super(message);
  }
}

export interface Notice {
  code: string;
  message: string;
}

export interface MergeRange {
  /** 1-based sheet rows and columns, inclusive. */
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

/**
 * A statement file reduced to text cells. Every value is a string; deciding
 * what a string means (a date, an amount) is the mapping step's job.
 */
export interface Grid {
  format: 'csv' | 'xlsx';
  rows: string[][];
  /** 1-based line (CSV) or sheet row (XLSX) each entry of `rows` came from. */
  sourceRows: number[];
  sheetName?: string;
  merges: MergeRange[];
  notices: Notice[];
}

export const PROBLEM_COPY = {
  empty: 'This file is empty. Choose a statement that has transactions in it.',
  unsupported_type:
    'Only CSV and XLSX files can be imported, and this file is a different type.',
  mismatch:
    'The contents of this file do not match its name, so it was not accepted. Export the statement again as a CSV or XLSX file.',
  corrupt:
    'This file could not be read. It may be damaged, so try exporting the statement again.',
  password_protected:
    'This Excel file is protected by a password, or is in an older Excel format. Remove the password or save it as an XLSX or CSV file, then try again.',
  too_large: `This file is larger than the ${IMPORT_LIMITS.maxFileBytes / 1024 / 1024} MB limit. Export a shorter date range and try again.`,
  too_many_rows: `This file has more than ${IMPORT_LIMITS.maxDataRows.toLocaleString('en-IN')} rows. Split it into smaller files, for example one per quarter, and import them one at a time.`,
  too_many_columns: `This file has more than ${IMPORT_LIMITS.maxColumns} columns, which is more than a bank statement normally has.`,
  no_table:
    'No table of rows and columns could be found in this file. A statement needs a heading row followed by transactions.',
} as const satisfies Record<FileProblemCode, string>;

export function problem(code: FileProblemCode): FileProblem {
  return new FileProblem(code, PROBLEM_COPY[code]);
}
