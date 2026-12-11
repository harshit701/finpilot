import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { readStatementFile } from './file-reader';
import { FileProblem, PROBLEM_COPY } from './grid';
import {
  detectStructure,
  checkMapping,
  suggestedMapping,
  noticesFor,
} from './structure';
import { mappingFits } from './mapping-fit';
import { readRow } from './row-reader';
import {
  buildXlsx,
  buildZipBomb,
  oleContainer,
} from '../../../test/support/xlsx-builder';

const fixture = (name: string) =>
  readFileSync(join(__dirname, '../../../test/fixtures/imports', name));

const problemOf = (fn: () => unknown): FileProblem => {
  try {
    fn();
  } catch (e) {
    if (e instanceof FileProblem) return e;
    throw e;
  }
  throw new Error('expected a FileProblem');
};

describe('CSV reading (Stories 5.1, 5.2)', () => {
  it('reads a comma file, skips the preamble and finds the headings', () => {
    const grid = readStatementFile(fixture('bank-comma.csv'), 'bank-comma.csv');
    const d = detectStructure(grid);
    expect(d.headers).toEqual([
      'Date',
      'Narration',
      'Chq/Ref No',
      'Withdrawal Amt.',
      'Deposit Amt.',
      'Closing Balance',
    ]);
    expect(grid.sourceRows[d.headerRow]).toBe(5);
    expect(d.dataRowCount).toBe(6);
    expect(d.amountMode).toBe('split');
    expect(d.roles.date?.column).toBe(0);
    expect(d.roles.description?.column).toBe(1);
    expect(d.roles.debit?.column).toBe(3);
    expect(d.roles.credit?.column).toBe(4);
    expect(d.roles.reference?.column).toBe(2);
    // The balance column is never mistaken for an amount.
    expect(Object.values(d.roles).map((r) => r?.column)).not.toContain(5);
    expect(d.dateFormat).toBe('DMY');
    expect(d.dateAmbiguous).toBe(false);
  });

  it('reads quoted commas and Indian grouping into exact paise', () => {
    const grid = readStatementFile(fixture('bank-comma.csv'), 'bank-comma.csv');
    const d = detectStructure(grid);
    const body = grid.rows.slice(d.headerRow + 1);
    const m = suggestedMapping(d);
    expect(checkMapping(m, d.headers)).toEqual([]);
    const rows = body.map((c) => readRow(c, m));
    expect(rows[1]).toMatchObject({
      date: '2026-11-02',
      amountMinor: 8500000,
      direction: 'INCOME',
      description: 'SALARY CREDIT, ACME PVT LTD',
    });
    expect(rows[2]).toMatchObject({
      amountMinor: 129950,
      direction: 'EXPENSE',
    });
    expect(rows[3].amountMinor).toBe(235000);
  });

  it('reads a semicolon file with signed amounts and bracketed negatives', () => {
    const grid = readStatementFile(
      fixture('semicolon-signed.csv'),
      'semicolon-signed.csv',
    );
    const d = detectStructure(grid);
    expect(d.amountMode).toBe('signed');
    expect(d.roles.amount?.column).toBe(2);
    expect(d.dateFormat).toBe('YMD');
    const m = suggestedMapping(d);
    const rows = grid.rows.slice(d.headerRow + 1).map((c) => readRow(c, m));
    expect(rows.map((r) => [r.amountMinor, r.direction])).toEqual([
      [18000, 'EXPENSE'],
      [125075, 'INCOME'],
      [1800000, 'EXPENSE'],
    ]);
    expect(rows[0].description).toBe('Coffee, large');
  });

  it('reads a tab-separated file', () => {
    const grid = readStatementFile(
      fixture('tab-separated.tsv'),
      'tab-separated.tsv',
    );
    const d = detectStructure(grid);
    expect(d.headers).toEqual(['Date', 'Details', 'Debit', 'Credit']);
    expect(d.amountMode).toBe('split');
  });

  it('strips a byte order mark so the first heading is clean', () => {
    const grid = readStatementFile(fixture('bom-utf8.csv'), 'bom-utf8.csv');
    expect(grid.rows[0][0]).toBe('Date');
    expect(detectStructure(grid).headers[0]).toBe('Date');
  });

  it('reads UTF-16 and Windows-1252 text', () => {
    const utf16 = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from('Date,Description,Amount\n13/11/2026,Chai,-20\n', 'utf16le'),
    ]);
    expect(readStatementFile(utf16, 'a.csv').rows[0][0]).toBe('Date');
    const latin = readStatementFile(fixture('latin1.csv'), 'latin1.csv');
    expect(latin.rows[1][1]).toBe('Café stop');
  });

  it('recognises a file with headings but no rows', () => {
    const grid = readStatementFile(fixture('headers-only.csv'), 'h.csv');
    const d = detectStructure(grid);
    expect(d.dataRowCount).toBe(0);
    expect(d.findings.map((f) => f.code)).toContain('no_data_rows');
  });

  it('ignores blank rows and blank columns', () => {
    const csv = 'Date,,Description,Amount,\n\n13/11/2026,,Tea,10,\n,,,,\n';
    const grid = readStatementFile(Buffer.from(csv), 'a.csv');
    expect(grid.rows).toEqual([
      ['Date', 'Description', 'Amount'],
      ['13/11/2026', 'Tea', '10'],
    ]);
  });

  it('reports a file with no date column precisely', () => {
    const grid = readStatementFile(
      Buffer.from('Name,Description,Amount\nA,Tea,10\nB,Coffee,20\n'),
      'a.csv',
    );
    const d = detectStructure(grid);
    expect(d.findings.map((f) => f.code)).toContain('no_date_column');
  });

  it('numbers duplicate and blank headings instead of colliding', () => {
    const grid = readStatementFile(
      Buffer.from('Date,Amount,Amount,\n13/11/2026,10,20,x\n'),
      'a.csv',
    );
    const d = detectStructure(grid);
    expect(d.displayHeaders).toEqual([
      'Date',
      'Amount',
      'Amount (2)',
      'Column D',
    ]);
    expect(noticesFor(grid, d).map((n) => n.code)).toContain(
      'duplicate_headings',
    );
  });

  it('asks about a date column that could be day-first or month-first', () => {
    const grid = readStatementFile(
      Buffer.from(
        'Date,Description,Amount\n03/04/2026,A,10\n05/06/2026,B,20\n',
      ),
      'a.csv',
    );
    const d = detectStructure(grid);
    expect(d.dateAmbiguous).toBe(true);
    expect(d.dateFormat).toBeNull();
    // The suggested mapping cannot be confirmed until the person chooses.
    expect(
      checkMapping(suggestedMapping(d), d.headers).map((p) => p.field),
    ).toContain('dateFormat');
  });
});

describe('Content validation (Story 5.1)', () => {
  it('rejects an empty file', () => {
    expect(
      problemOf(() => readStatementFile(Buffer.alloc(0), 'a.csv')).code,
    ).toBe('empty');
    expect(
      problemOf(() => readStatementFile(Buffer.from('  \n \n'), 'a.csv')).code,
    ).toBe('empty');
  });

  it('rejects a binary file renamed to .csv', () => {
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(200, 1),
    ]);
    expect(problemOf(() => readStatementFile(png, 'statement.csv')).code).toBe(
      'unsupported_type',
    );
    const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n');
    expect(problemOf(() => readStatementFile(pdf, 'statement.csv')).code).toBe(
      'unsupported_type',
    );
  });

  it('rejects an xlsx renamed to .csv, and text renamed to .xlsx', () => {
    const xlsx = buildXlsx([
      {
        name: 'S',
        rows: [
          ['Date', 'Amount'],
          ['1', '2'],
        ],
      },
    ]);
    expect(problemOf(() => readStatementFile(xlsx, 'a.csv')).code).toBe(
      'mismatch',
    );
    expect(
      problemOf(() =>
        readStatementFile(Buffer.from('Date,Amount\n1,2\n'), 'a.xlsx'),
      ).code,
    ).toBe('mismatch');
  });

  it('rejects an unsupported extension', () => {
    expect(
      problemOf(() =>
        readStatementFile(Buffer.from('Date,Amount\n1,2\n'), 'a.pdf'),
      ).code,
    ).toBe('unsupported_type');
  });

  it('reports a password-protected or legacy Excel file plainly', () => {
    const e = problemOf(() => readStatementFile(oleContainer(), 'a.xlsx'));
    expect(e.code).toBe('password_protected');
    expect(e.message).toBe(PROBLEM_COPY.password_protected);
  });

  it('reports a corrupt xlsx readably, never a parser error', () => {
    const good = buildXlsx([
      {
        name: 'S',
        rows: [
          ['Date', 'Amount'],
          ['1', '2'],
        ],
      },
    ]);
    const broken = Buffer.concat([good.subarray(0, 120), Buffer.alloc(300, 7)]);
    const e = problemOf(() => readStatementFile(broken, 'a.xlsx'));
    expect(['corrupt', 'unsupported_type']).toContain(e.code);
    expect(e.message).not.toMatch(/zlib|inflate|saxes|undefined|Unexpected/i);

    const text = Buffer.from('PK\x03\x04 not really a zip');
    expect(problemOf(() => readStatementFile(text, 'a.xlsx')).message).toBe(
      PROBLEM_COPY.corrupt,
    );
  });

  it('rejects a file over the size limit and one with too many rows', () => {
    expect(
      problemOf(() =>
        readStatementFile(Buffer.alloc(5 * 1024 * 1024 + 1, 65), 'a.csv'),
      ).code,
    ).toBe('too_large');
    const many =
      'Date,Description,Amount\n' + '13/11/2026,Tea,10\n'.repeat(5500);
    expect(
      problemOf(() => readStatementFile(Buffer.from(many), 'a.csv')).code,
    ).toBe('too_many_rows');
  });
});

describe('XLSX reading (Stories 5.1, 5.2)', () => {
  it('converts spreadsheet date serials and reads numbers stored as text', () => {
    const xlsx = buildXlsx([
      {
        name: 'Statement',
        rows: [
          ['Date', 'Narration', 'Amount'],
          [{ date: 46000 }, 'Coffee', { text: '-180.50' }],
          [{ date: 46001 }, 'Salary', 85000],
          [{ date: 46002 }, 'Float noise', 1234.5599999999999],
        ],
      },
    ]);
    const grid = readStatementFile(xlsx, 'a.xlsx');
    expect(grid.format).toBe('xlsx');
    const d = detectStructure(grid);
    expect(d.dateFormat).toBe('YMD');
    const m = suggestedMapping(d);
    const rows = grid.rows.slice(d.headerRow + 1).map((c) => readRow(c, m));
    expect(rows[0]).toMatchObject({
      date: '2025-12-09',
      amountMinor: 18050,
      direction: 'EXPENSE',
    });
    expect(rows[1]).toMatchObject({
      date: '2025-12-10',
      amountMinor: 8500000,
      direction: 'INCOME',
    });
    expect(rows[2].amountMinor).toBe(123456);
  });

  it('reads plain serial numbers in a date column when they are not date-formatted', () => {
    const xlsx = buildXlsx([
      {
        name: 'S',
        rows: [
          ['Date', 'Description', 'Amount'],
          [46000, 'A', 10],
          [46001, 'B', 20],
        ],
      },
    ]);
    const d = detectStructure(readStatementFile(xlsx, 'a.xlsx'));
    expect(d.dateFormat).toBe('SERIAL');
  });

  it('skips preamble and reports merged cells', () => {
    const xlsx = buildXlsx([
      {
        name: 'S',
        merges: ['A1:C1', 'B3:C4'],
        rows: [
          ['Account statement'],
          ['Customer: A. Person'],
          [],
          ['Date', 'Description', 'Amount'],
          [{ date: 46000 }, 'Tea', -10],
        ],
      },
    ]);
    const grid = readStatementFile(xlsx, 'a.xlsx');
    const d = detectStructure(grid);
    expect(grid.sourceRows[d.headerRow]).toBe(4);
    expect(noticesFor(grid, d).map((n) => n.code)).toContain('merged_header');
  });

  it('never evaluates a formula and reads only the stored value', () => {
    const xlsx = buildXlsx([
      {
        name: 'S',
        rows: [
          ['Date', 'Description', 'Amount'],
          [
            { date: 46000 },
            { formula: 'HYPERLINK("http://evil","x")', cached: 'Tea' },
            { formula: 'A2*1000', cached: 42 },
          ],
        ],
      },
    ]);
    const grid = readStatementFile(xlsx, 'a.xlsx');
    expect(grid.rows[1][1]).toBe('Tea');
    expect(grid.rows[1][2]).toBe('42');
  });

  it('reads the first visible sheet with data and says so', () => {
    const xlsx = buildXlsx([
      { name: 'Hidden', hidden: true, rows: [['x', 'y']] },
      {
        name: 'One',
        rows: [
          ['Date', 'Description', 'Amount'],
          [{ date: 46000 }, 'A', 1],
        ],
      },
      {
        name: 'Two',
        rows: [
          ['Date', 'Description', 'Amount'],
          [{ date: 46001 }, 'B', 2],
        ],
      },
    ]);
    const grid = readStatementFile(xlsx, 'a.xlsx');
    expect(grid.sheetName).toBe('One');
    expect(grid.notices.map((n) => n.code)).toContain('multiple_sheets');
  });

  it('stops a compression bomb whether or not it lies about its size', () => {
    const honest = buildZipBomb(60 * 1024 * 1024, false);
    expect(honest.length).toBeLessThan(1024 * 1024);
    expect(problemOf(() => readStatementFile(honest, 'a.xlsx')).code).toBe(
      'too_large',
    );
    const liar = buildZipBomb(60 * 1024 * 1024, true);
    expect(problemOf(() => readStatementFile(liar, 'a.xlsx')).code).toBe(
      'too_large',
    );
  });

  it('rejects a sheet with too many rows while reading, not after', () => {
    const rows: (string | number)[][] = [['Date', 'Description', 'Amount']];
    for (let i = 0; i < 5600; i++) rows.push(['13/11/2026', 'Tea', 10]);
    const xlsx = buildXlsx([{ name: 'S', rows }]);
    expect(problemOf(() => readStatementFile(xlsx, 'a.xlsx')).code).toBe(
      'too_many_rows',
    );
  });

  it('refuses an archive whose parts are not an xlsx workbook', () => {
    const notWorkbook = Buffer.concat([
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      deflateRawSync(Buffer.from('hi')),
    ]);
    expect(problemOf(() => readStatementFile(notWorkbook, 'a.xlsx')).code).toBe(
      'corrupt',
    );
  });
});

describe('Remembered mappings (Story 5.3)', () => {
  it('detects a mapping that no longer fits the data', () => {
    const grid = readStatementFile(
      Buffer.from(
        'Date,Description,Amount\n2026-11-13,Tea,10\n2026-11-14,Tee,20\n',
      ),
      'a.csv',
    );
    const d = detectStructure(grid);
    const stale = { ...suggestedMapping(d), dateFormat: 'DMY' as const };
    const fit = mappingFits(grid.rows.slice(1), stale);
    expect(fit.fits).toBe(false);
    expect(fit.reason).toMatch(/dates/i);
    expect(mappingFits(grid.rows.slice(1), suggestedMapping(d)).fits).toBe(
      true,
    );
  });
});
