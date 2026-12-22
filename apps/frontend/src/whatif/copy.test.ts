import { describe, expect, it } from 'vitest';
import { goalSideText, goalWhatIfLine, moneyLeftLine, rangeText, WHATIF_COPY } from './copy';
import { lintTone } from '../understanding/toneLint';
import type { GoalRange, Projection } from '../api/goals';

const strings = (v: unknown): string[] =>
  typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : [];

const ranges: GoalRange[] = [
  { kind: 'NOT_ENOUGH_HISTORY', monthsAvailable: 1, monthsRequired: 3 },
  { kind: 'NOT_ENOUGH_HISTORY', monthsAvailable: 2, monthsRequired: 3 },
  { kind: 'NOT_WITHIN_RANGE', monthsUsed: 6 },
  { kind: 'RANGE', monthsUsed: 6, earliestMonths: 5, latestMonths: 5, earliestMonth: '2027-05', latestMonth: '2027-05', lowPercentile: 20, highPercentile: 80 },
  { kind: 'RANGE', monthsUsed: 4, earliestMonths: 4, latestMonths: 9, earliestMonth: '2027-04', latestMonth: '2027-09', lowPercentile: 20, highPercentile: 80 },
  { kind: 'RANGE', monthsUsed: 6, earliestMonths: 4, latestMonths: null, earliestMonth: '2027-04', latestMonth: null, lowPercentile: 20, highPercentile: 80 },
];
const projections: Projection[] = [
  { kind: 'REACHED' },
  { kind: 'INSUFFICIENT_HISTORY', monthsAvailable: 1, monthsRequired: 3 },
  { kind: 'NO_SURPLUS', typicalMinor: -100 },
  { kind: 'PROJECTED', typicalMinor: 800000, monthsNeeded: 5, projectedMonth: '2027-05', distant: false, volatile: false, range: { fastestMonths: 5, slowestMonths: 5 } },
];

describe('what-if and range copy (Stories 12.5, 12.6, 7.6)', () => {
  const all = [
    ...strings(WHATIF_COPY),
    moneyLeftLine('₹8,000', '₹10,000'),
    moneyLeftLine(null, null),
    ...ranges.map((r) => rangeText(r) ?? ''),
    ...projections.map((p) => goalWhatIfLine('Laptop', goalSideText(p), goalSideText(p))),
  ].filter(Boolean);
  it.each(all)('%s passes the tone lint', (text) => {
    expect({ text, violations: lintTone(text) }).toEqual({ text, violations: [] });
  });

  it('states the range with its basis in words', () => {
    expect(rangeText(ranges[4])).toBe(
      'If the coming months look like the last 4 months, this could be reached between Apr 2027 and Sep 2027.',
    );
  });
});
