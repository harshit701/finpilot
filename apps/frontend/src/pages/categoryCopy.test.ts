import { describe, expect, it } from 'vitest';
import { KIND_COPY, entryKindLabel, entryKindShort } from './categoryCopy';
import { lintTone } from '../understanding/toneLint';

describe('category kind copy tone', () => {
  it('has no directive, evaluative or product wording', () => {
    for (const { title, blurb } of Object.values(KIND_COPY)) {
      expect(lintTone(title), title).toEqual([]);
      expect(lintTone(blurb), blurb).toEqual([]);
    }
  });
});

describe('entry kind labels', () => {
  const kinds = ['EXPENSE', 'INCOME', 'INVESTING', 'TRANSFER', undefined] as const;
  const directions = ['EXPENSE', 'INCOME'] as const;

  it('names an entry by its category kind, not only by its direction', () => {
    expect(entryKindLabel('INVESTING', 'EXPENSE')).toBe('Investing entry, money out (put into investing)');
    expect(entryKindLabel('INVESTING', 'INCOME')).toBe('Investing entry, money in (taken out of investing)');
    expect(entryKindLabel('TRANSFER', 'EXPENSE')).toBe('Money moved between your own accounts');
    expect(entryKindShort('INVESTING', 'EXPENSE')).toBe('investing');
  });

  it('names the money the same way round as History does', () => {
    // History shows a SIP as "Money out"; the edit screen must not call it money going in.
    expect(entryKindLabel('INVESTING', 'EXPENSE')).toMatch(/money out/);
    expect(entryKindLabel('INVESTING', 'EXPENSE')).not.toMatch(/money (going|coming) in/);
    expect(entryKindLabel('INVESTING', 'INCOME')).toMatch(/money in/);
  });

  it('keeps the old meaning for an entry with no category', () => {
    expect(entryKindLabel(undefined, 'EXPENSE')).toBe('Spending entry');
    expect(entryKindLabel(undefined, 'INCOME')).toBe('Income entry');
  });

  it('passes the tone lint in every combination', () => {
    for (const k of kinds) {
      for (const d of directions) {
        expect(lintTone(entryKindLabel(k, d))).toEqual([]);
        expect(lintTone(entryKindShort(k, d))).toEqual([]);
      }
    }
  });
});
