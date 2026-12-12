import {
  changeOf,
  compareCategories,
  whyUnavailable,
  type Sufficiency,
} from './comparison';

describe('period comparison arithmetic (Story 6.4)', () => {
  it('is arithmetically correct, in absolute and proportional terms', () => {
    expect(changeOf(150_000, 100_000)).toMatchObject({
      changeMinor: 50_000,
      changePercent: 50,
      state: 'changed',
    });
    expect(changeOf(50_000, 100_000)).toMatchObject({
      changeMinor: -50_000,
      changePercent: -50,
    });
    expect(changeOf(100_000, 100_000)).toMatchObject({
      changeMinor: 0,
      changePercent: 0,
      state: 'unchanged',
    });
  });

  it('rounds the percentage half away from zero, in integers', () => {
    expect(changeOf(10_005, 10_000).changePercent).toBe(0);
    expect(changeOf(10_050, 10_000).changePercent).toBe(1);
    expect(changeOf(9_950, 10_000).changePercent).toBe(-1);
  });

  it('never divides by a zero previous period', () => {
    const c = changeOf(500_000, 0);
    expect(c.changePercent).toBeNull();
    expect(c.state).toBe('previous_zero');
    expect(c.changeMinor).toBe(500_000);
    expect(JSON.stringify(c)).not.toMatch(/Infinity|NaN/);
  });

  it('gives no percentage for money left over against a zero or negative base', () => {
    expect(changeOf(100_000, -50_000, false).changePercent).toBeNull();
    expect(changeOf(-100_000, 50_000, false).changePercent).toBeNull();
    expect(changeOf(0, 0, false).changePercent).toBeNull();
    expect(changeOf(150_000, 100_000, false).changePercent).toBe(50);
  });

  it('describes a category that is new or absent instead of an unbounded change', () => {
    const rows = compareCategories(
      [
        { categoryId: 'a', name: 'Food', colour: null, amountMinor: 300_000 },
        { categoryId: 'n', name: 'Travel', colour: null, amountMinor: 900_000 },
      ],
      [
        { categoryId: 'a', name: 'Food', colour: null, amountMinor: 200_000 },
        { categoryId: 'g', name: 'Gifts', colour: null, amountMinor: 100_000 },
      ],
    );
    const by = Object.fromEntries(rows.map((r) => [r.name, r]));
    expect(by.Travel).toMatchObject({
      categoryState: 'new',
      changePercent: null,
    });
    expect(by.Gifts).toMatchObject({
      categoryState: 'none_now',
      currentMinor: 0,
      previousMinor: 100_000,
    });
    expect(by.Food).toMatchObject({
      categoryState: 'changed',
      changePercent: 50,
    });
    // Largest movement first.
    expect(rows.map((r) => r.name)).toEqual(['Travel', 'Food', 'Gifts']);
  });

  describe('when a comparison would mean nothing', () => {
    const ok: Sufficiency = {
      earliestDate: '2026-01-01',
      previousFrom: '2026-11-01',
      previousTo: '2026-11-11',
      previousCount: 10,
      currentCount: 8,
    };
    it('allows a comparison with enough on both sides', () => {
      expect(whyUnavailable(ok)).toBeNull();
    });
    it('says there is no earlier data', () => {
      expect(whyUnavailable({ ...ok, earliestDate: null })).toBe(
        'no_earlier_data',
      );
      expect(whyUnavailable({ ...ok, earliestDate: '2026-12-02' })).toBe(
        'no_earlier_data',
      );
    });
    it('does not compare against a window the history only partly covers', () => {
      expect(whyUnavailable({ ...ok, earliestDate: '2026-11-05' })).toBe(
        'history_starts_mid_period',
      );
    });
    it('states an empty or thin previous period', () => {
      expect(whyUnavailable({ ...ok, previousCount: 0 })).toBe(
        'previous_period_empty',
      );
      expect(whyUnavailable({ ...ok, previousCount: 2 })).toBe(
        'too_little_data',
      );
    });
    it('holds a comparison back when the current period has only one or two entries', () => {
      expect(whyUnavailable({ ...ok, currentCount: 2 })).toBe(
        'too_few_entries',
      );
    });
  });
});
