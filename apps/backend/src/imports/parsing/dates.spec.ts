import { inferDateFormat, readDate } from './dates';

describe('readDate', () => {
  it('reads each format by its explicit rule', () => {
    expect(readDate('2026-12-31', 'YMD')).toBe('2026-12-31');
    expect(readDate('2026/1/5', 'YMD')).toBe('2026-01-05');
    expect(readDate('31/12/2026', 'DMY')).toBe('2026-12-31');
    expect(readDate('31-12-2026', 'DMY')).toBe('2026-12-31');
    expect(readDate('31.12.26', 'DMY')).toBe('2026-12-31');
    expect(readDate('12/31/2026', 'MDY')).toBe('2026-12-31');
    expect(readDate('31 Dec 2026', 'DMY_TEXT')).toBe('2026-12-31');
    expect(readDate('31-Dec-26', 'DMY_TEXT')).toBe('2026-12-31');
    expect(readDate('1 September 2026', 'DMY_TEXT')).toBe('2026-09-01');
    expect(readDate('Dec 31, 2026', 'MDY_TEXT')).toBe('2026-12-31');
    expect(readDate('20261231', 'YYYYMMDD')).toBe('2026-12-31');
  });

  it('applies day-first and month-first differently to the same text', () => {
    expect(readDate('03/04/2026', 'DMY')).toBe('2026-04-03');
    expect(readDate('03/04/2026', 'MDY')).toBe('2026-03-04');
    expect(readDate('13/04/2026', 'MDY')).toBeNull();
  });

  it('rejects dates that do not exist', () => {
    expect(readDate('31/02/2026', 'DMY')).toBeNull();
    expect(readDate('29/02/2025', 'DMY')).toBeNull();
    expect(readDate('29/02/2028', 'DMY')).toBe('2028-02-29');
    expect(readDate('2026-13-01', 'YMD')).toBeNull();
    expect(readDate('', 'DMY')).toBeNull();
    expect(readDate('hello', 'DMY')).toBeNull();
  });

  it('ignores a time of day', () => {
    expect(readDate('31/12/2026 14:32:10', 'DMY')).toBe('2026-12-31');
    expect(readDate('2026-12-31T10:00:00', 'YMD')).toBe('2026-12-31');
    expect(readDate('31/12/2026 2:05 PM', 'DMY')).toBe('2026-12-31');
  });

  it('converts spreadsheet serial numbers', () => {
    expect(readDate('45000', 'SERIAL')).toBe('2023-03-15');
    expect(readDate('46022', 'SERIAL')).toBe('2025-12-31');
    expect(readDate('46022.75', 'SERIAL')).toBe('2025-12-31');
    expect(readDate('59', 'SERIAL')).toBeNull();
  });
});

describe('inferDateFormat (Story 5.2: from the whole column)', () => {
  it('is decided by a later row even when the first row is ambiguous', () => {
    const r = inferDateFormat(['03/04/2026', '05/04/2026', '27/04/2026']);
    expect(r.format).toBe('DMY');
    expect(r.ambiguous).toBe(false);
  });

  it('picks month-first when a later row can only be month-first', () => {
    const r = inferDateFormat(['03/04/2026', '04/27/2026']);
    expect(r.format).toBe('MDY');
  });

  it('asks instead of guessing when day and month are always 12 or under', () => {
    const r = inferDateFormat(['03/04/2026', '05/06/2026', '11/12/2026']);
    expect(r.ambiguous).toBe(true);
    expect(r.format).toBeNull();
    expect(r.candidates.map((c) => c.format).sort()).toEqual(['DMY', 'MDY']);
  });

  it('recognises year-first and text months unambiguously', () => {
    expect(inferDateFormat(['2026-01-02', '2026-03-04']).format).toBe('YMD');
    expect(inferDateFormat(['02-Jan-2026', '04-Mar-2026']).format).toBe(
      'DMY_TEXT',
    );
  });

  it('reports no date column cleanly', () => {
    const r = inferDateFormat(['hello', 'world']);
    expect(r.format).toBeNull();
    expect(r.confidence).toBe('none');
    expect(inferDateFormat([]).total).toBe(0);
  });

  it('tolerates a few unreadable cells', () => {
    const r = inferDateFormat([
      '13/01/2026',
      '14/01/2026',
      '15/01/2026',
      '16/01/2026',
      '17/01/2026',
      'n/a',
    ]);
    expect(r.format).toBe('DMY');
    expect(r.confidence).toBe('medium');
  });
});
