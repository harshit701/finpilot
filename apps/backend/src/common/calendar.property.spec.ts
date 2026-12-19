import fc from 'fast-check';
import {
  addDays,
  daysBetweenInclusive,
  isCalendarDate,
  periodRange,
  shiftPeriod,
  startOfWeek,
  todayInIST,
  type Period,
} from './calendar';

/**
 * R1 Money invariants: period maths. Every total is a sum over a period, so
 * periods must tile the calendar exactly: no day counted twice, no day lost.
 */

const DAY_MS = 86_400_000;
const date = fc
  .integer({ min: Date.UTC(2000, 0, 1), max: Date.UTC(2099, 11, 31) })
  .map((ms) =>
    new Date(Math.floor(ms / DAY_MS) * DAY_MS).toISOString().slice(0, 10),
  );
const period = fc.constantFrom<Period>('week', 'month', 'year');

describe('R1 money invariants: calendar periods', () => {
  it('generates only real calendar dates', () => {
    fc.assert(fc.property(date, (d) => expect(isCalendarDate(d)).toBe(true)));
  });

  it('puts every date inside its own period', () => {
    fc.assert(
      fc.property(period, date, (p, d) => {
        const { from, to, days } = periodRange(p, d);
        expect(from <= d && d <= to).toBe(true);
        expect(daysBetweenInclusive(from, to)).toBe(days);
      }),
    );
  });

  it('starts every week on a Monday and makes it seven days long', () => {
    fc.assert(
      fc.property(date, (d) => {
        const { from, days } = periodRange('week', d);
        expect(new Date(`${from}T00:00:00Z`).getUTCDay()).toBe(1);
        expect(days).toBe(7);
        expect(startOfWeek(d)).toBe(from);
      }),
    );
  });

  it('tiles the calendar: the next period starts the day after this one ends', () => {
    fc.assert(
      fc.property(period, date, (p, d) => {
        const here = periodRange(p, d);
        const next = periodRange(p, shiftPeriod(p, d, 1));
        const prev = periodRange(p, shiftPeriod(p, d, -1));
        expect(next.from).toBe(addDays(here.to, 1));
        expect(prev.to).toBe(addDays(here.from, -1));
      }),
    );
  });

  it('gives every date in a period the same period', () => {
    fc.assert(
      fc.property(period, date, fc.nat({ max: 400 }), (p, d, offset) => {
        const range = periodRange(p, d);
        const inside = addDays(range.from, offset % range.days);
        expect(periodRange(p, inside)).toEqual(range);
      }),
    );
  });

  it('changes "today" exactly at midnight IST, not midnight UTC', () => {
    fc.assert(
      fc.property(date, (d) => {
        // 00:00 IST on d is 18:30 UTC the day before.
        const midnightIst = Date.parse(`${d}T00:00:00+05:30`);
        expect(todayInIST(new Date(midnightIst))).toBe(d);
        expect(todayInIST(new Date(midnightIst - 1))).toBe(addDays(d, -1));
      }),
    );
  });
});
