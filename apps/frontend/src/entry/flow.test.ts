import { describe, expect, it } from 'vitest';
import { directionForKind } from './flow';

describe('direction when the kind of entry changes', () => {
  it('makes spending money out and income money in', () => {
    expect(directionForKind('INCOME', 'EXPENSE', 'INCOME')).toBe('EXPENSE');
    expect(directionForKind('EXPENSE', 'INCOME', 'EXPENSE')).toBe('INCOME');
  });

  it('starts investing on money out after an income entry', () => {
    expect(directionForKind('INCOME', 'INVESTING', 'INCOME')).toBe('EXPENSE');
  });

  it('starts transfers on money out after an income entry', () => {
    expect(directionForKind('INCOME', 'TRANSFER', 'INCOME')).toBe('EXPENSE');
  });

  it('starts investing on money out after a spending entry', () => {
    expect(directionForKind('EXPENSE', 'INVESTING', 'EXPENSE')).toBe('EXPENSE');
  });

  it('keeps the choice the person made when moving between investing and transfers', () => {
    expect(directionForKind('INVESTING', 'TRANSFER', 'INCOME')).toBe('INCOME');
    expect(directionForKind('TRANSFER', 'INVESTING', 'INCOME')).toBe('INCOME');
    expect(directionForKind('TRANSFER', 'INVESTING', 'EXPENSE')).toBe('EXPENSE');
  });
});
