import { describe, expect, it } from 'vitest';
import { COPY, describeChange, emptyPeriodBody, emptyPeriodTitle, transferLine } from './copy';
import { lintTone } from './toneLint';
import type { Change } from '../api/dashboard';

const change = (over: Partial<Change>): Change => ({
  currentMinor: 0,
  previousMinor: 0,
  changeMinor: 0,
  changePercent: null,
  state: 'changed',
  note: null,
  ...over,
});

describe('tone review of interface copy (Story 7.6)', () => {
  it.each(Object.entries(COPY))('%s passes the tone lint', (_key, text) => {
    expect({ text, violations: lintTone(text) }).toEqual({ text, violations: [] });
  });

  it('words the transfer line as a fact, with no rating', () => {
    const text = transferLine('₹8,000');
    expect({ text, violations: lintTone(text) }).toEqual({ text, violations: [] });
  });

  it('states an empty period as a fact, with no implication that anyone is behind', () => {
    for (const period of ['week', 'month', 'year']) {
      for (const first of [null, 'Tue, 3 Nov 2026']) {
        const text = `${emptyPeriodTitle(period)}. ${emptyPeriodBody(period, 'Week of Mon 7 Dec 2026', first)}`;
        expect({ text, violations: lintTone(text) }).toEqual({ text, violations: [] });
      }
    }
    expect(emptyPeriodBody('month', 'November 2026', 'Tue, 3 Nov 2026')).toContain('Your first entry is from');
    expect(emptyPeriodBody('month', 'November 2026', null)).not.toContain('first entry');
  });

  it('describes a change as plain arithmetic, in both absolute and proportional terms', () => {
    expect(describeChange(change({ changeMinor: 530000, changePercent: 442 }), 'November')).toBe(
      '₹5,300 more than November (442%)',
    );
    expect(describeChange(change({ changeMinor: -330000, changePercent: -38 }), 'November', true)).toBe(
      '₹3,300 less left than November (38%)',
    );
  });

  it('gives no percentage when none exists, and states a zero previous period', () => {
    expect(describeChange(change({ changeMinor: 100000 }), 'November')).toBe('₹1,000 more than November');
    const zero = change({ changeMinor: 500, state: 'previous_zero', note: 'Nothing was recorded.' });
    expect(describeChange(zero, 'November')).toBe('Nothing was recorded.');
    expect(describeChange(change({ state: 'unchanged' }), 'November')).toBe('No difference from November');
  });

  it('never produces evaluative wording or arrows for any change', () => {
    const cases = [
      change({ changeMinor: 1, changePercent: 1 }),
      change({ changeMinor: -99999999, changePercent: -100 }),
      change({ changeMinor: 12345678, changePercent: 9999 }),
    ];
    for (const c of cases) {
      for (const left of [false, true]) {
        const text = describeChange(c, 'the same stretch of November', left);
        expect({ text, violations: lintTone(text) }).toEqual({ text, violations: [] });
      }
    }
  });
});
