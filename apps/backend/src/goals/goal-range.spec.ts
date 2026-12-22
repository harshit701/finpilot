import { buildRange } from './goal-range';

const today = '2026-12-22';

describe('goal dates as a range (Story 12.6)', () => {
  it('gives about five months for six steady months of ₹8,000 left and ₹40,000 needed (test 1)', () => {
    const r = buildRange({
      remainingMinor: 4_000_000,
      surpluses: Array<number>(6).fill(800_000),
      today,
    });
    expect(r).toEqual(
      expect.objectContaining({
        kind: 'RANGE',
        earliestMonths: 5,
        latestMonths: 5,
        earliestMonth: '2027-05',
        monthsUsed: 6,
      }),
    );
  });

  it('shows no range with fewer than three months of data (test 2)', () => {
    expect(
      buildRange({ remainingMinor: 100, surpluses: [800_000, 800_000], today }),
    ).toEqual({
      kind: 'NOT_ENOUGH_HISTORY',
      monthsAvailable: 2,
      monthsRequired: 3,
    });
  });

  it('widens when months differ, with the earlier end first', () => {
    const r = buildRange({
      remainingMinor: 4_000_000,
      surpluses: [200_000, 1_400_000, 800_000, 300_000, 1_300_000, 800_000],
      today,
    });
    if (r.kind !== 'RANGE') throw new Error(r.kind);
    expect(r.earliestMonths).toBeLessThan(r.latestMonths!);
    expect(r.earliestMonths).toBeGreaterThanOrEqual(3);
    expect(r.latestMonths).toBeLessThanOrEqual(20);
  });

  it('is the same every time for the same history', () => {
    const input = {
      remainingMinor: 4_000_000,
      surpluses: [200_000, 1_400_000, 800_000, -300_000, 1_300_000, 800_000],
      today,
    };
    expect(buildRange(input)).toEqual(buildRange(input));
  });

  it('says it is not within reach when months leave nothing', () => {
    expect(
      buildRange({
        remainingMinor: 4_000_000,
        surpluses: [-100, 0, -500, 0, 0, -1],
        today,
      }).kind,
    ).toBe('NOT_WITHIN_RANGE');
  });

  it('uses only the last six months', () => {
    const r = buildRange({
      remainingMinor: 4_000_000,
      surpluses: [-9_000_000, ...Array<number>(6).fill(800_000)],
      today,
    });
    expect(r).toEqual(
      expect.objectContaining({ earliestMonths: 5, monthsUsed: 6 }),
    );
  });

  it('says reached when nothing remains', () => {
    expect(buildRange({ remainingMinor: 0, surpluses: [], today })).toEqual({
      kind: 'REACHED',
    });
  });
});
