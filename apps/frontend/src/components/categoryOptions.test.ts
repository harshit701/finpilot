import { describe, expect, it } from 'vitest';
import type { Category, CategoryType } from '../api/categories';
import { editCategoryOptions, filterCategoryOptions, initialEditCategory } from './categoryOptions';

const cat = (id: string, type: CategoryType): Category => ({
  id,
  name: id,
  type,
  icon: null,
  colour: null,
  isDefault: true,
  transactionCount: 0,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
});

const categories = [
  cat('Groceries', 'EXPENSE'),
  cat('Salary', 'INCOME'),
  cat('Investments', 'INVESTING'),
  cat('Mutual fund SIP', 'INVESTING'),
  cat('Card bill', 'TRANSFER'),
];

describe('edit dialog category options (QA D4)', () => {
  it('keeps an investing entry in its own category instead of showing Uncategorised', () => {
    const sip = { direction: 'EXPENSE' as const, categoryId: 'Investments' };
    expect(initialEditCategory(sip, categories)).toBe('Investments');
  });

  it('lets an investing entry move to another investing category, grouped by kind', () => {
    const options = editCategoryOptions('EXPENSE', categories);
    expect(options[0]).toEqual({ value: '', label: 'Uncategorised' });
    expect(options.filter((o) => o.group === 'Investing').map((o) => o.value)).toEqual([
      'Investments',
      'Mutual fund SIP',
    ]);
    expect(options.find((o) => o.value === 'Groceries')?.group).toBe('Spending');
    expect(options.find((o) => o.value === 'Card bill')?.group).toBe('Transfers');
  });

  it('never offers an income category on money out, or a spending one on money in', () => {
    expect(editCategoryOptions('EXPENSE', categories).map((o) => o.value)).not.toContain('Salary');
    expect(editCategoryOptions('INCOME', categories).map((o) => o.value)).not.toContain('Groceries');
    expect(initialEditCategory({ direction: 'INCOME', categoryId: 'Groceries' }, categories)).toBe('');
  });

  it('keeps an uncategorised entry uncategorised', () => {
    expect(initialEditCategory({ direction: 'EXPENSE', categoryId: null }, categories)).toBe('');
  });
});

describe('History category filter options (QA D8)', () => {
  it('lists investing and transfer categories as well as spending and income', () => {
    const options = filterCategoryOptions(categories);
    expect(options.map((o) => o.group)).toEqual(['Spending', 'Income', 'Investing', 'Investing', 'Transfers']);
  });
});
