import { describe, expect, it } from 'vitest';
import { CHECK_COPY } from './copy';
import { lintTone } from '../understanding/toneLint';

describe('check copy (Stories 12.8, 7.6, R7)', () => {
  it.each(Object.entries(CHECK_COPY))('%s passes the tone lint and shows no score', (_k, v) => {
    const text = typeof v === 'function' ? v('Money spent on food') : v;
    expect({ text, violations: lintTone(text) }).toEqual({ text, violations: [] });
    expect(text).not.toMatch(/score|streak|points|correct|wrong|\d+ of \d+/i);
  });
});
