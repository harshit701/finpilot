import {
  LONG_ABSENCE_DAYS,
  prominenceFor,
  readStateFor,
} from './education.service';

const NOW = new Date('2026-12-11T10:00:00Z');
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);
const delivery = (
  over: Partial<Parameters<typeof prominenceFor>[0] & object> = {},
) => ({
  contentVersion: 1,
  lastShownAt: daysAgo(2),
  shownCount: 1,
  dismissedAt: null as Date | null,
  ...over,
});

describe('education decay (Story 7.5)', () => {
  it('surfaces normally the first time', () => {
    expect(prominenceFor(undefined, 1, NOW)).toBe('normal');
  });

  it('reduces prompting after the first couple of views', () => {
    expect(prominenceFor(delivery({ shownCount: 1 }), 1, NOW)).toBe('normal');
    expect(prominenceFor(delivery({ shownCount: 2 }), 1, NOW)).toBe('reduced');
    expect(prominenceFor(delivery({ shownCount: 9 }), 1, NOW)).toBe('reduced');
  });

  it('treats dismissal as a stronger signal than viewing', () => {
    expect(prominenceFor(delivery({ dismissedAt: daysAgo(1) }), 1, NOW)).toBe(
      'hidden',
    );
  });

  it('shows a substantively revised version again, even after dismissal', () => {
    const d = delivery({ shownCount: 5, dismissedAt: daysAgo(1) });
    expect(prominenceFor(d, 2, NOW)).toBe('normal');
    expect(readStateFor(d, 2)).toBe('updated');
  });

  it('does not reset on a tone-only edit, because the version has not moved', () => {
    const d = delivery({ shownCount: 4 });
    expect(prominenceFor(d, 1, NOW)).toBe('reduced');
    expect(readStateFor(d, 1)).toBe('seen');
  });

  it('does not treat someone returning after a long absence as having read it yesterday', () => {
    const d = delivery({
      shownCount: 6,
      lastShownAt: daysAgo(LONG_ABSENCE_DAYS + 5),
    });
    expect(prominenceFor(d, 1, NOW)).toBe('normal');
  });

  it('reports new, updated and seen read states', () => {
    expect(readStateFor(undefined, 1)).toBe('new');
    expect(readStateFor(delivery(), 2)).toBe('updated');
    expect(readStateFor(delivery(), 1)).toBe('seen');
  });
});
