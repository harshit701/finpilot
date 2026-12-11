import { addMonths, isAged, istDate } from './staleness';

describe('staleness (Story 4.3)', () => {
  it('adds calendar months and clamps to the end of a short month', () => {
    expect(addMonths('2026-11-30', 3)).toBe('2027-02-28');
    expect(addMonths('2026-08-31', 6)).toBe('2027-02-28');
    expect(addMonths('2026-12-12', 3)).toBe('2027-03-12');
    expect(addMonths('2026-12-12', 12)).toBe('2027-12-12');
  });

  it('money set aside and obligations age after 3 months', () => {
    const at = new Date('2026-09-12T06:00:00Z');
    expect(isAged('savedMinor', at, '2026-12-12')).toBe(false);
    expect(isAged('savedMinor', at, '2026-12-13')).toBe(true);
    expect(isAged('obligations', at, '2026-12-13')).toBe(true);
  });

  it('insurance answers age after 12 months, not before', () => {
    const at = new Date('2025-12-12T06:00:00Z');
    expect(isAged('healthCover', at, '2026-12-12')).toBe(false);
    expect(isAged('termCover', at, '2026-12-13')).toBe(true);
    // Eleven months old is not aged.
    expect(
      isAged('healthCover', new Date('2026-01-12T06:00:00Z'), '2026-12-12'),
    ).toBe(false);
  });

  it('an unanswered fact is never aged', () => {
    expect(isAged('savedMinor', null, '2030-01-01')).toBe(false);
  });

  it('counts the IST calendar date of an instant', () => {
    // 19:00 UTC is already the next day in IST.
    expect(istDate(new Date('2026-12-11T19:00:00Z'))).toBe('2026-12-12');
  });
});
