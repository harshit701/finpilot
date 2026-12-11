import { readAmount } from './amount';

const minor = (input: unknown) => {
  const r = readAmount(input);
  if (!r.ok) throw new Error(`${String(input)}: ${r.reason}`);
  return r.minor;
};

describe('readAmount (exact paise, Story 5.4)', () => {
  it.each([
    ['0', 0],
    ['5', 500],
    ['250.5', 25050],
    ['250.50', 25050],
    ['0.07', 7],
    ['.5', 50],
    ['₹1,250.75', 125075],
    ['Rs. 1,250.75', 125075],
    ['Rs1250', 125000],
    ['INR 1,250.75', 125075],
    ['1250.75 INR', 125075],
    ['1,23,456.78', 12345678],
    ['12,34,56,789.00', 1234567890_0],
    ['1,234,567.89', 123456789],
    ['1 234.50', 123450],
    ['1 234.50', 123450],
    ['12.500', 1250],
    ['00012.30', 1230],
  ])('reads %s as %d paise', (text, expected) => {
    expect(minor(text)).toBe(expected);
  });

  it('is exact where floating point would drift', () => {
    // 0.1 + 0.2 and 1.15 * 100 are the classic float failures.
    expect(minor('0.30')).toBe(30);
    expect(minor('1.15')).toBe(115);
    expect(minor('4.35')).toBe(435);
    expect(minor('1234567890.12')).toBe(123456789012);
    expect(minor('99999999999.99')).toBe(9999999999999);
  });

  it('reads signs, brackets and trailing markers', () => {
    expect(readAmount('-180.00')).toMatchObject({
      minor: 18000,
      negative: true,
    });
    expect(readAmount('−180.00')).toMatchObject({ negative: true });
    expect(readAmount('(18,000.00)')).toMatchObject({
      minor: 1800000,
      negative: true,
    });
    expect(readAmount('1250.00-')).toMatchObject({ negative: true });
    expect(readAmount('₹-250')).toMatchObject({ minor: 25000, negative: true });
    expect(readAmount('+75')).toMatchObject({ minor: 7500, negative: false });
    expect(readAmount('1,250.00 Cr')).toMatchObject({
      marker: 'CR',
      minor: 125000,
    });
    expect(readAmount('450 Dr')).toMatchObject({ marker: 'DR', minor: 45000 });
  });

  it('reports excess decimals instead of rounding', () => {
    for (const t of ['12.345', '0.001', '1,000.999', '5.125']) {
      expect(readAmount(t)).toMatchObject({
        ok: false,
        reason: 'excess_decimals',
      });
    }
  });

  it('rejects a comma used as the decimal mark', () => {
    for (const t of ['12,5', '1.234,56', '99,99']) {
      expect(readAmount(t)).toMatchObject({
        ok: false,
        reason: 'decimal_comma',
      });
    }
  });

  it('rejects odd grouping and other currencies', () => {
    expect(readAmount('1,2345.00')).toMatchObject({
      ok: false,
      reason: 'bad_grouping',
    });
    expect(readAmount('12,34')).toMatchObject({ ok: false });
    expect(readAmount('$12.00')).toMatchObject({
      ok: false,
      reason: 'other_currency',
    });
    expect(readAmount('€5')).toMatchObject({
      ok: false,
      reason: 'other_currency',
    });
  });

  it('rejects things that are not numbers', () => {
    for (const t of ['abc', '1.2.3', '12a', '1e5', '--5x']) {
      expect(readAmount(t)).toMatchObject({ ok: false });
    }
    expect(readAmount('')).toMatchObject({ ok: false, reason: 'blank' });
    expect(readAmount(null)).toMatchObject({ ok: false, reason: 'blank' });
    expect(readAmount('   ')).toMatchObject({ ok: false, reason: 'blank' });
  });

  it('rejects amounts beyond what the app can record', () => {
    expect(readAmount('100000000000.01')).toMatchObject({
      ok: false,
      reason: 'too_large',
    });
    expect(readAmount('99999999999999999999')).toMatchObject({
      ok: false,
      reason: 'too_large',
    });
  });

  it('always returns a safe integer', () => {
    const r = readAmount('99999999999.99');
    expect(r.ok && Number.isSafeInteger(r.minor)).toBe(true);
  });
});
