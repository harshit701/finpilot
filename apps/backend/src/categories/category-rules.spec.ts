import { categoryAcceptsDirection, typesFor } from './category-rules';
import { DEFAULT_CATEGORIES } from './default-categories';

describe('category rules (Story 10.1)', () => {
  it('spending takes money out only, income takes money in only', () => {
    expect(categoryAcceptsDirection('EXPENSE', 'EXPENSE')).toBe(true);
    expect(categoryAcceptsDirection('EXPENSE', 'INCOME')).toBe(false);
    expect(categoryAcceptsDirection('INCOME', 'INCOME')).toBe(true);
    expect(categoryAcceptsDirection('INCOME', 'EXPENSE')).toBe(false);
  });

  it('investing and transfer accept either direction', () => {
    for (const type of ['INVESTING', 'TRANSFER'] as const) {
      expect(categoryAcceptsDirection(type, 'EXPENSE')).toBe(true);
      expect(categoryAcceptsDirection(type, 'INCOME')).toBe(true);
    }
  });

  it('lists the types an entry of each direction can be filed under', () => {
    expect(typesFor('EXPENSE').sort()).toEqual([
      'EXPENSE',
      'INVESTING',
      'TRANSFER',
    ]);
    expect(typesFor('INCOME').sort()).toEqual([
      'INCOME',
      'INVESTING',
      'TRANSFER',
    ]);
  });

  it('starts every account with 16 spending, 3 income, 1 investing, 1 transfer', () => {
    const count = (t: string) =>
      DEFAULT_CATEGORIES.filter((c) => c.type === t).length;
    expect([
      count('EXPENSE'),
      count('INCOME'),
      count('INVESTING'),
      count('TRANSFER'),
    ]).toEqual([16, 3, 1, 1]);
  });
});
