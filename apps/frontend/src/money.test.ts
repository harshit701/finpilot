import { describe, expect, it } from 'vitest';
import { formatRupees, parseAmount } from './money';

const paise = (input: string) => {
  const r = parseAmount(input);
  return r.ok ? r.paise : r.message;
};

describe('parseAmount', () => {
  it.each([
    ['250', 25000],
    ['250.5', 25050],
    ['250.50', 25050],
    ['0.01', 1],
    ['.5', 50],
    ['1,250', 125000],
    ['1,25,000.75', 12500075],
    ['₹ 1,250', 125000],
    ['₹1250', 125000],
    ['Rs. 99', 9900],
    ['rs 99.99', 9999],
    ['INR 10', 1000],
    ['  42  ', 4200],
    ['007', 700],
  ])('normalises %s to %i paise', (input, expected) => {
    expect(paise(input)).toBe(expected);
  });

  it('is exact for values that floating point gets wrong', () => {
    // 0.1 + 0.2 style traps: 1.15 * 100 === 114.99999999999999 in floats.
    expect(paise('1.15')).toBe(115);
    expect(paise('8.2')).toBe(820);
    expect(paise('4.35')).toBe(435);
  });

  it('rejects excess precision instead of rounding', () => {
    expect(paise('10.999')).toMatch(/two decimal places/);
    expect(paise('0.001')).toMatch(/two decimal places/);
  });

  it('rejects zero, negatives and non-numbers with an explanation', () => {
    expect(paise('0')).toMatch(/more than zero/);
    expect(paise('0.00')).toMatch(/more than zero/);
    expect(paise('-50')).toMatch(/minus sign/);
    expect(paise('abc')).toMatch(/digits only/);
    expect(paise('12abc')).toMatch(/digits only/);
    expect(paise('1.2.3')).toMatch(/digits only/);
    expect(paise('.')).toMatch(/digits only/);
    expect(paise('')).toMatch(/Enter an amount/);
    expect(paise('   ')).toMatch(/Enter an amount/);
  });

  it('accepts the largest amount and rejects one paisa more', () => {
    expect(paise('100000000000')).toBe(10_000_000_000_000);
    expect(paise('100000000000.01')).toMatch(/more than this app/);
    expect(paise('9999999999999999')).toMatch(/more than this app/);
  });
});

describe('formatRupees', () => {
  it.each([
    [0, '₹0'],
    [100, '₹1'],
    [12345, '₹123.45'],
    [99900, '₹999'],
    [100000, '₹1,000'],
    [12500075, '₹1,25,000.75'],
    [10_000_000_000_000, '₹1,00,00,00,00,000'],
  ])('formats %i paise as %s', (input, expected) => {
    expect(formatRupees(input)).toBe(expected);
  });
});
