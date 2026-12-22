import { dueOn, nextInterval } from './schedule';
import { CHECKS, CHECK_CATALOG } from './checks-catalog';
import { lintTone } from '../content/tone-lint';

describe('spaced review (Story 12.8)', () => {
  it('asks a first right answer again after 3 days', () => {
    expect(nextInterval(null, true)).toBe('D3');
    expect(dueOn('2026-12-22', 'D3')).toBe('2026-12-25');
  });

  it('moves a right answer at the 3-day review to 2 weeks, and a wrong one to 3 days (test 1)', () => {
    expect(nextInterval('D3', true)).toBe('W2');
    expect(dueOn('2026-12-25', 'W2')).toBe('2027-01-08');
    expect(nextInterval('D3', false)).toBe('D3');
  });

  it('moves on to 2 months, and stays there', () => {
    expect(nextInterval('W2', true)).toBe('M2');
    expect(nextInterval('M2', true)).toBe('M2');
    expect(nextInterval('M2', false)).toBe('D3');
  });

  it('carries at most two questions per lesson, each with wording in the content store', () => {
    const per = new Map<string, number>();
    for (const c of CHECKS)
      per.set(c.lessonKey, (per.get(c.lessonKey) ?? 0) + 1);
    expect(Math.max(...per.values())).toBeLessThanOrEqual(2);
    const keys = new Set(CHECK_CATALOG.map((e) => e.key));
    for (const c of CHECKS) {
      expect(keys.has(c.key)).toBe(true);
      expect(c.options.some((o) => o.id === c.correct)).toBe(true);
    }
  });
});

describe('check options (Story 7.6)', () => {
  const texts = CHECKS.flatMap((c) =>
    c.options.flatMap((o) => (o.text ? [o.text] : [])),
  );
  it.each(texts)('%s passes the tone lint', (text) => {
    expect(lintTone(text)).toEqual([]);
  });
});
