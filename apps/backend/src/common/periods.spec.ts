import {
  addDays,
  daysBetweenInclusive,
  periodRange,
  shiftPeriod,
  startOfWeek,
} from './calendar';
import { allocateShares } from './money';

describe('periodRange', () => {
  it('week runs Monday to Sunday and contains the anchor', () => {
    expect(periodRange('week', '2026-12-11')).toEqual({
      from: '2026-12-07',
      to: '2026-12-13',
      days: 7,
    });
  });

  it('a week spanning a month boundary is one range', () => {
    expect(periodRange('week', '2026-12-01')).toMatchObject({
      from: '2026-11-30',
      to: '2026-12-06',
    });
    expect(periodRange('week', '2027-01-01')).toMatchObject({
      from: '2026-12-28',
      to: '2027-01-03',
    });
  });

  it('month handles short months and leap years', () => {
    expect(periodRange('month', '2026-02-14')).toEqual({
      from: '2026-02-01',
      to: '2026-02-28',
      days: 28,
    });
    expect(periodRange('month', '2024-02-14').days).toBe(29);
    expect(periodRange('month', '2026-12-31').days).toBe(31);
  });

  it('year handles leap years', () => {
    expect(periodRange('year', '2026-06-01')).toEqual({
      from: '2026-01-01',
      to: '2026-12-31',
      days: 365,
    });
    expect(periodRange('year', '2024-06-01').days).toBe(366);
  });

  it('agrees with startOfWeek, the definition filters rely on', () => {
    for (const d of ['2026-03-01', '2026-12-13', '2027-01-04']) {
      expect(periodRange('week', d).from).toBe(startOfWeek(d));
    }
  });
});

describe('shiftPeriod', () => {
  it('steps to the neighbouring period at month and year edges', () => {
    expect(shiftPeriod('month', '2026-03-15', -1)).toBe('2026-02-28');
    expect(shiftPeriod('month', '2026-12-15', 1)).toBe('2027-01-01');
    expect(shiftPeriod('month', '2024-03-01', -1)).toBe('2024-02-29');
    expect(shiftPeriod('year', '2026-06-01', -1)).toBe('2025-12-31');
    expect(shiftPeriod('year', '2026-06-01', 1)).toBe('2027-01-01');
    expect(shiftPeriod('week', '2026-12-09', -1)).toBe('2026-12-06');
    expect(shiftPeriod('week', '2026-12-09', 1)).toBe('2026-12-14');
  });

  it('previous then next returns to the same period', () => {
    for (const p of ['week', 'month', 'year'] as const) {
      const back = shiftPeriod(p, '2026-03-31', -1);
      expect(periodRange(p, shiftPeriod(p, back, 1))).toEqual(
        periodRange(p, '2026-03-31'),
      );
    }
  });
});

describe('date arithmetic', () => {
  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
  });

  it('counts days inclusively', () => {
    expect(daysBetweenInclusive('2026-12-01', '2026-12-01')).toBe(1);
    expect(daysBetweenInclusive('2026-12-01', '2026-12-11')).toBe(11);
  });
});

describe('allocateShares', () => {
  it('always sums to exactly 100', () => {
    for (const amounts of [
      [1, 1, 1],
      [1000, 1000, 1000],
      [333, 333, 334],
      [1, 2, 3, 4, 5, 6, 7],
      [99999999, 1],
      [5],
    ]) {
      const shares = allocateShares(amounts);
      expect(shares.reduce((a, b) => a + b, 0)).toBe(100);
    }
  });

  it('gives the largest remainders the extra points, ties to the earlier entry', () => {
    expect(allocateShares([1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocateShares([50, 50])).toEqual([50, 50]);
    expect(allocateShares([2, 1])).toEqual([67, 33]);
  });

  it('is exact on very large amounts', () => {
    const big = 10_000_000_000_000;
    expect(allocateShares([big, big, big, big])).toEqual([25, 25, 25, 25]);
  });

  it('returns zeros for an empty or all-zero set', () => {
    expect(allocateShares([])).toEqual([]);
    expect(allocateShares([0, 0])).toEqual([0, 0]);
  });
});
