import {
  daysInMonth,
  endOfMonth,
  isCalendarDate,
  startOfMonth,
  startOfWeek,
  todayInIST,
} from './calendar';
import { divideRounded } from './money';

describe('calendar', () => {
  describe('todayInIST', () => {
    it('puts a late-evening UTC instant on the next IST day', () => {
      // 19:00 UTC on the 31st is 00:30 IST on the 1st.
      expect(todayInIST(new Date('2026-03-31T19:00:00Z'))).toBe('2026-04-01');
    });

    it('keeps a just-before-midnight IST entry on its own day', () => {
      // 23:59 IST on the 31st is 18:29 UTC the same day.
      expect(todayInIST(new Date('2026-03-31T18:29:00Z'))).toBe('2026-03-31');
      expect(todayInIST(new Date('2026-03-31T18:30:00Z'))).toBe('2026-04-01');
    });
  });

  describe('isCalendarDate', () => {
    it.each(['2026-01-31', '2024-02-29', '2000-01-01'])('accepts %s', (d) =>
      expect(isCalendarDate(d)).toBe(true),
    );

    it.each([
      '2026-02-30',
      '2025-02-29',
      '2026-13-01',
      '2026-1-5',
      '2026-01-01T00:00:00Z',
      '',
      '01/02/2026',
    ])('rejects %s', (d) => expect(isCalendarDate(d)).toBe(false));

    it('rejects non-strings', () => {
      expect(isCalendarDate(20260101)).toBe(false);
      expect(isCalendarDate(null)).toBe(false);
    });
  });

  describe('weeks start on Monday', () => {
    it('maps every day of one week to the same Monday', () => {
      for (const d of [
        '2026-12-07',
        '2026-12-08',
        '2026-12-09',
        '2026-12-10',
        '2026-12-11',
        '2026-12-12',
        '2026-12-13',
      ]) {
        expect(startOfWeek(d)).toBe('2026-12-07');
      }
      expect(startOfWeek('2026-12-14')).toBe('2026-12-14');
    });

    it('crosses a month and a year boundary', () => {
      expect(startOfWeek('2027-01-01')).toBe('2026-12-28');
      expect(startOfWeek('2026-03-01')).toBe('2026-02-23');
    });
  });

  describe('months', () => {
    it('handles short months and leap years', () => {
      expect(endOfMonth('2026-02-10')).toBe('2026-02-28');
      expect(endOfMonth('2024-02-10')).toBe('2024-02-29');
      expect(endOfMonth('2100-02-10')).toBe('2100-02-28');
      expect(endOfMonth('2000-02-10')).toBe('2000-02-29');
      expect(daysInMonth('2026-04-15')).toBe(30);
      expect(daysInMonth('2026-12-15')).toBe(31);
      expect(startOfMonth('2026-12-15')).toBe('2026-12-01');
    });
  });
});

describe('divideRounded', () => {
  it('rounds half away from zero', () => {
    expect(divideRounded(5, 2)).toBe(3);
    expect(divideRounded(-5, 2)).toBe(-3);
    expect(divideRounded(7, 3)).toBe(2);
    expect(divideRounded(8, 3)).toBe(3);
    expect(divideRounded(1, 3)).toBe(0);
  });

  it('is exact when the division is exact', () => {
    expect(divideRounded(600, 3)).toBe(200);
  });

  it('refuses fractions and zero', () => {
    expect(() => divideRounded(1.5, 2)).toThrow(RangeError);
    expect(() => divideRounded(1, 0)).toThrow(RangeError);
  });
});
