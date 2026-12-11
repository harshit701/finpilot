import { SaxesParser } from 'saxes';
import {
  FileProblem,
  Grid,
  IMPORT_LIMITS,
  MergeRange,
  Notice,
  problem,
} from './grid';
import { ZipEntry, ZipError, readZipDirectory, readZipEntry } from './zip';
import { readDate } from './dates';

/**
 * XLSX reading, built for untrusted files:
 *  - parts are inflated with hard ceilings (see zip.ts);
 *  - formulas are never evaluated: only the value the file already stored is
 *    read, as text;
 *  - the XML parser does not resolve external or custom entities;
 *  - rows and columns are counted as they stream past and the read stops at
 *    the limit, so memory stays bounded.
 */
const MAX_SHEET_XML = 40 * 1024 * 1024;
const MAX_SHARED_STRINGS_XML = 12 * 1024 * 1024;
const MAX_SMALL_XML = 2 * 1024 * 1024;
/** Header rows and preamble allowed on top of the data rows. */
const ROW_SLACK = 250;

/** Built-in number formats that are dates (ECMA-376, 18.8.30). */
const BUILTIN_DATE_FORMATS = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36,
  45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58,
]);

/** True when a custom format code has date tokens outside quotes/brackets. */
function isDateFormatCode(code: string): boolean {
  const stripped = code
    .replace(/"[^"]*"/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\\./g, '');
  return /[dmyhs]/i.test(stripped) && !/^[#0?,.%\s]*$/.test(stripped);
}

function parseXml(
  xml: Buffer,
  handlers: {
    open?: (name: string, attrs: Record<string, string>) => void;
    text?: (text: string) => void;
    close?: (name: string) => void;
  },
) {
  const parser = new SaxesParser({ xmlns: false });
  let failure: Error | null = null;
  parser.on('error', (e) => {
    failure ??= e;
  });
  parser.on('opentag', (tag) => {
    handlers.open?.(tag.name, tag.attributes);
  });
  if (handlers.text) parser.on('text', handlers.text);
  parser.on('closetag', (tag) => handlers.close?.(tag.name));
  try {
    parser.write(xml.toString('utf8'));
    parser.close();
  } catch (e) {
    // A limit raised by a handler is a finding about the file, not damage.
    if (e instanceof FileProblem) throw e;
    failure ??= e as Error;
  }
  if (failure) throw problem('corrupt');
}

function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const code = ch.charCodeAt(0);
    if (code < 65 || code > 90) break;
    n = n * 26 + (code - 64);
  }
  return n;
}

function parseRef(ref: string): { row: number; col: number } | null {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  if (!m) return null;
  return { row: Number(m[2]), col: colIndex(m[1]) };
}

/** Day number to calendar date. Spreadsheet serials are the only input. */
function serialToDate(serial: number): string | null {
  return readDate(String(Math.floor(serial)), 'SERIAL');
}

/**
 * A stored number as text. Spreadsheets keep binary floating point, so a
 * value typed as 1234.56 may be stored as 1234.5599999999999. Spreadsheets
 * themselves show 15 significant digits, so that is what is read here: it is
 * the figure the person sees in the file, not a rounding of their data.
 */
function numberText(raw: string): string {
  const n = Number(raw);
  if (!Number.isFinite(n)) return '';
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
  const fixed = n.toPrecision(15);
  if (/e/i.test(fixed)) return raw;
  return fixed.includes('.') ? fixed.replace(/\.?0+$/, '') : fixed;
}

export function readXlsx(buf: Buffer): Grid {
  let entries: Map<string, ZipEntry>;
  try {
    entries = readZipDirectory(buf);
  } catch (e) {
    if (e instanceof ZipError) {
      throw problem(
        e.failure === 'encrypted'
          ? 'password_protected'
          : e.failure === 'too_large'
            ? 'too_large'
            : 'corrupt',
      );
    }
    throw e;
  }

  const part = (name: string, max: number): Buffer | null => {
    const entry = entries.get(name);
    if (!entry) return null;
    try {
      return readZipEntry(buf, entry, max);
    } catch (e) {
      if (e instanceof ZipError) {
        throw problem(e.failure === 'too_large' ? 'too_large' : 'corrupt');
      }
      throw e;
    }
  };

  const workbookXml = part('xl/workbook.xml', MAX_SMALL_XML);
  if (!workbookXml || !entries.has('[Content_Types].xml')) {
    throw problem('unsupported_type');
  }

  // Sheets, in workbook order, with the part each one lives in.
  const sheets: { name: string; rid: string; hidden: boolean }[] = [];
  parseXml(workbookXml, {
    open: (name, a) => {
      if (name === 'sheet') {
        sheets.push({
          name: a.name ?? 'Sheet',
          rid: a['r:id'] ?? '',
          hidden: a.state === 'hidden' || a.state === 'veryHidden',
        });
      }
    },
  });
  const relsXml = part('xl/_rels/workbook.xml.rels', MAX_SMALL_XML);
  const targets = new Map<string, string>();
  if (relsXml) {
    parseXml(relsXml, {
      open: (name, a) => {
        if (name === 'Relationship' && a.Id && a.Target) {
          const t = a.Target.startsWith('/')
            ? a.Target.slice(1)
            : `xl/${a.Target}`;
          targets.set(a.Id, t.replace(/^xl\/\.\.\//, ''));
        }
      },
    });
  }

  // Shared strings: cells hold an index into this list.
  const shared: string[] = [];
  const sharedXml = part('xl/sharedStrings.xml', MAX_SHARED_STRINGS_XML);
  if (sharedXml) {
    let inSi = false;
    let inT = false;
    let skip = 0;
    let cur = '';
    parseXml(sharedXml, {
      open: (name) => {
        if (name === 'si') {
          inSi = true;
          cur = '';
        } else if (name === 'rPh') skip++;
        else if (name === 't' && inSi && skip === 0) inT = true;
      },
      text: (t) => {
        if (inT && cur.length < IMPORT_LIMITS.maxCellChars) cur += t;
      },
      close: (name) => {
        if (name === 't') inT = false;
        else if (name === 'rPh') skip--;
        else if (name === 'si') {
          inSi = false;
          shared.push(cur.slice(0, IMPORT_LIMITS.maxCellChars));
        }
      },
    });
  }

  // Which cell styles are dates.
  const dateStyle: boolean[] = [];
  const stylesXml = part('xl/styles.xml', MAX_SMALL_XML);
  if (stylesXml) {
    const custom = new Map<number, string>();
    let inXfs = false;
    parseXml(stylesXml, {
      open: (name, a) => {
        if (name === 'numFmt') {
          custom.set(Number(a.numFmtId), a.formatCode ?? '');
        } else if (name === 'cellXfs') inXfs = true;
        else if (name === 'xf' && inXfs) {
          const id = Number(a.numFmtId ?? 0);
          dateStyle.push(
            BUILTIN_DATE_FORMATS.has(id) ||
              (custom.has(id) && isDateFormatCode(custom.get(id) ?? '')),
          );
        }
      },
      close: (name) => {
        if (name === 'cellXfs') inXfs = false;
      },
    });
  }

  const notices: Notice[] = [];
  const visible = sheets.filter((s) => !s.hidden);
  if (visible.length === 0) throw problem('corrupt');

  let result: {
    rows: string[][];
    sourceRows: number[];
    merges: MergeRange[];
    sheetName: string;
  } | null = null;
  let withData = 0;

  for (const sheet of visible) {
    const target = targets.get(sheet.rid);
    const xml = target ? part(target, MAX_SHEET_XML) : null;
    if (!xml) continue;
    const read = readSheet(xml, shared, dateStyle);
    if (read.rows.length > 0) {
      withData++;
      result ??= { ...read, sheetName: sheet.name };
    }
  }
  if (!result) throw problem('empty');
  if (withData > 1) {
    notices.push({
      code: 'multiple_sheets',
      message: `This workbook has ${withData} sheets with data. Only the first, "${result.sheetName}", was read.`,
    });
  }

  return {
    format: 'xlsx',
    rows: result.rows,
    sourceRows: result.sourceRows,
    sheetName: result.sheetName,
    merges: result.merges,
    notices,
  };
}

function readSheet(
  xml: Buffer,
  shared: string[],
  dateStyle: boolean[],
): { rows: string[][]; sourceRows: number[]; merges: MergeRange[] } {
  const rowMap = new Map<number, Map<number, string>>();
  const merges: MergeRange[] = [];
  let nonEmptyRows = 0;

  let cell: { row: number; col: number; type: string; style: number } | null =
    null;
  let v = '';
  let inV = false;
  let inInline = false;
  let inInlineT = false;
  let inlineText = '';
  let skip = 0;
  let currentRow = 0;
  let nextCol = 0;

  const commit = () => {
    if (!cell) return;
    let text = '';
    const raw = inlineText !== '' ? inlineText : v;
    switch (cell.type) {
      case 's':
        text = shared[Number(raw)] ?? '';
        break;
      case 'inlineStr':
        text = inlineText;
        break;
      case 'str':
        text = raw;
        break;
      case 'b':
        text = raw === '1' ? 'TRUE' : raw === '0' ? 'FALSE' : '';
        break;
      case 'e':
        text = '';
        break;
      case 'd':
        text = raw.slice(0, 10);
        break;
      default:
        if (raw !== '') {
          if (dateStyle[cell.style]) {
            const n = Number(raw);
            text = (Number.isFinite(n) ? serialToDate(n) : null) ?? raw;
          } else {
            text = numberText(raw);
          }
        }
    }
    text = text.trim().slice(0, IMPORT_LIMITS.maxCellChars);
    if (text !== '') {
      if (cell.col > IMPORT_LIMITS.maxColumns + 60)
        throw problem('too_many_columns');
      let row = rowMap.get(cell.row);
      if (!row) {
        nonEmptyRows++;
        if (nonEmptyRows > IMPORT_LIMITS.maxDataRows + ROW_SLACK) {
          throw problem('too_many_rows');
        }
        row = new Map();
        rowMap.set(cell.row, row);
      }
      row.set(cell.col, text);
    }
    cell = null;
  };

  parseXml(xml, {
    open: (name, a) => {
      if (name === 'row') {
        currentRow = a.r ? Number(a.r) : currentRow + 1;
        nextCol = 0;
      } else if (name === 'c') {
        const ref = a.r ? parseRef(a.r) : null;
        const col = ref ? ref.col : nextCol + 1;
        nextCol = col;
        cell = {
          row: ref ? ref.row : currentRow,
          col,
          type: a.t ?? 'n',
          style: Number(a.s ?? 0),
        };
        v = '';
        inlineText = '';
      } else if (name === 'v') inV = true;
      else if (name === 'f') skip++;
      else if (name === 'is') inInline = true;
      else if (name === 'rPh') skip++;
      else if (name === 't' && inInline && skip === 0) inInlineT = true;
      else if (name === 'mergeCell' && a.ref) {
        const [from, to] = a.ref.split(':');
        const f = parseRef(from);
        const t = parseRef(to ?? from);
        if (f && t && merges.length < 1000) {
          merges.push({ r1: f.row, c1: f.col, r2: t.row, c2: t.col });
        }
      }
    },
    text: (t) => {
      if (skip > 0) return;
      if (inV && v.length < IMPORT_LIMITS.maxCellChars) v += t;
      else if (inInlineT && inlineText.length < IMPORT_LIMITS.maxCellChars) {
        inlineText += t;
      }
    },
    close: (name) => {
      if (name === 'v') inV = false;
      else if (name === 'f' || name === 'rPh') skip--;
      else if (name === 'is') inInline = false;
      else if (name === 't') inInlineT = false;
      else if (name === 'c') commit();
    },
  });

  const rowNumbers = [...rowMap.keys()].sort((a, b) => a - b);
  const width = Math.max(
    0,
    ...[...rowMap.values()].map((r) => Math.max(...r.keys())),
  );
  if (width > IMPORT_LIMITS.maxColumns + 60) throw problem('too_many_columns');
  const rows = rowNumbers.map((n) => {
    const r = rowMap.get(n)!;
    return Array.from({ length: width }, (_, i) => r.get(i + 1) ?? '');
  });
  return { rows, sourceRows: rowNumbers, merges };
}
