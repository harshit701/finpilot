import { parse } from 'csv-parse/sync';
import { Grid, IMPORT_LIMITS, Notice, problem } from './grid';
import { readXlsx } from './xlsx-reader';

export type SniffedKind = 'xlsx' | 'csv' | 'legacy_office' | 'other';

const DELIMITERS = [',', ';', '\t', '|'] as const;

/** What a file actually is, judged from its bytes and never from its name. */
export function sniffKind(buf: Buffer): SniffedKind {
  // OLE container: password-protected .xlsx, or an old .xls/.doc.
  if (
    buf.length >= 8 &&
    buf.readUInt32BE(0) === 0xd0cf11e0 &&
    buf.readUInt32BE(4) === 0xa1b11ae1
  ) {
    return 'legacy_office';
  }
  if (buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50) return 'xlsx';
  // A zip with an empty first entry or spanned marker is still a zip.
  if (buf.length >= 4 && buf.readUInt32LE(0) === 0x06054b50) return 'xlsx';

  const head = buf.subarray(0, 8);
  const magic = head.toString('latin1');
  if (
    magic.startsWith('%PDF') ||
    magic.startsWith('\x89PNG') ||
    magic.startsWith('GIF8') ||
    magic.startsWith('MZ') ||
    magic.startsWith('\x7fELF') ||
    (head[0] === 0xff && head[1] === 0xd8)
  ) {
    return 'other';
  }

  // Text: UTF-16 with a byte order mark is text; otherwise a NUL byte means
  // binary data.
  if (hasBom16(buf)) return 'csv';
  const sample = buf.subarray(0, Math.min(buf.length, 64 * 1024));
  if (sample.includes(0)) return 'other';
  let control = 0;
  for (const b of sample) {
    if (b < 9 || (b > 13 && b < 32)) control++;
  }
  return control / Math.max(sample.length, 1) > 0.02 ? 'other' : 'csv';
}

const hasBom16 = (buf: Buffer) =>
  buf.length >= 2 &&
  ((buf[0] === 0xff && buf[1] === 0xfe) ||
    (buf[0] === 0xfe && buf[1] === 0xff));

/** Decodes bytes to text: BOM-aware, then strict UTF-8, then Windows-1252. */
export function decodeText(buf: Buffer): string {
  if (
    buf.length >= 3 &&
    buf[0] === 0xef &&
    buf[1] === 0xbb &&
    buf[2] === 0xbf
  ) {
    return buf.toString('utf8', 3);
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.toString('utf16le', 2);
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf.subarray(2));
    swapped.swap16();
    return swapped.toString('utf16le');
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

function tryParse(
  text: string,
  delimiter: string,
  toLine?: number,
): string[][] {
  return parse(text, {
    delimiter,
    quote: '"',
    relax_quotes: true,
    relax_column_count: true,
    skip_empty_lines: false,
    to_line: toLine,
    max_record_size: 256 * 1024,
  });
}

/**
 * Picks the delimiter that gives the most rows of the same, widest shape in
 * the first lines. Preamble lines above the header do not decide the outcome
 * because they are outvoted by the rows below them.
 */
export function detectDelimiter(text: string): string {
  let best = ',';
  let bestScore = 0;
  for (const d of DELIMITERS) {
    let rows: string[][];
    try {
      rows = tryParse(text, d, 60);
    } catch {
      continue;
    }
    const widths = new Map<number, number>();
    for (const r of rows) {
      const filled = r.filter((c) => c.trim() !== '').length;
      if (filled >= 2) widths.set(r.length, (widths.get(r.length) ?? 0) + 1);
    }
    for (const [width, count] of widths) {
      const score = count * width;
      if (score > bestScore) {
        bestScore = score;
        best = d;
      }
    }
  }
  return best;
}

function readCsv(buf: Buffer): Grid {
  const text = decodeText(buf);
  if (text.trim() === '') throw problem('empty');
  const delimiter = detectDelimiter(text);
  let records: string[][];
  try {
    records = tryParse(text, delimiter);
  } catch {
    throw problem('corrupt');
  }
  const rows: string[][] = [];
  const sourceRows: number[] = [];
  records.forEach((r, i) => {
    rows.push(r.map((c) => c.trim().slice(0, IMPORT_LIMITS.maxCellChars)));
    sourceRows.push(i + 1);
  });
  const notices: Notice[] = [];
  return { format: 'csv', rows, sourceRows, merges: [], notices };
}

/**
 * Trims blank rows and columns, and rejects a table that is too wide or too
 * long. Row numbers in `sourceRows` still point at the original file.
 */
export function tidyGrid(grid: Grid): Grid {
  const keep: number[] = [];
  grid.rows.forEach((r, i) => {
    if (r.some((c) => c !== '')) keep.push(i);
  });
  if (keep.length === 0) throw problem('empty');

  let rows = keep.map((i) => grid.rows[i]);
  const sourceRows = keep.map((i) => grid.sourceRows[i]);

  const width = Math.max(...rows.map((r) => r.length));
  const usedCols: number[] = [];
  for (let c = 0; c < width; c++) {
    if (rows.some((r) => (r[c] ?? '') !== '')) usedCols.push(c);
  }
  rows = rows.map((r) => usedCols.map((c) => r[c] ?? ''));
  if (usedCols.length > IMPORT_LIMITS.maxColumns) {
    throw problem('too_many_columns');
  }
  if (rows.length > IMPORT_LIMITS.maxDataRows + 250) {
    throw problem('too_many_rows');
  }
  return { ...grid, rows, sourceRows };
}

const EXT = /\.([a-z0-9]+)$/i;

/** Reads an uploaded statement, validating by content, into a clean grid. */
export function readStatementFile(buf: Buffer, fileName: string): Grid {
  if (buf.length === 0) throw problem('empty');
  if (buf.length > IMPORT_LIMITS.maxFileBytes) throw problem('too_large');

  const kind = sniffKind(buf);
  const ext = EXT.exec(fileName)?.[1]?.toLowerCase() ?? '';
  const textExt = ['csv', 'txt', 'tsv'].includes(ext);

  if (kind === 'legacy_office') throw problem('password_protected');
  if (kind === 'other') throw problem('unsupported_type');
  // A name that says one thing about contents that say another is rejected,
  // so a renamed file is never mistaken for a valid one.
  if (kind === 'xlsx' && ext !== 'xlsx') {
    throw problem(textExt || ext === '' ? 'mismatch' : 'unsupported_type');
  }
  if (kind === 'csv' && ext === 'xlsx') throw problem('mismatch');
  if (kind === 'csv' && !textExt) throw problem('unsupported_type');

  const grid = kind === 'xlsx' ? readXlsx(buf) : readCsv(buf);
  return tidyGrid(grid);
}
