import { describe, expect, it } from 'vitest';
import { LESSON_COPY } from './copy';
import { lintTone } from '../understanding/toneLint';

const strings = (v: unknown): string[] =>
  typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : [];

describe('lesson copy (Stories 12.7, 7.6)', () => {
  it.each(strings(LESSON_COPY))('%s passes the tone lint', (text) => {
    expect({ text, violations: lintTone(text) }).toEqual({ text, violations: [] });
  });
});
