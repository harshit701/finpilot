import { describe, expect, it } from 'vitest';
import { MERCHANT_COPY } from './copy';
import { lintTone } from '../understanding/toneLint';

const render = (v: unknown): string =>
  typeof v === 'function' ? (v as (...a: string[]) => string)('swiggy', 'Food & dining') : String(v);

describe('merchant memory copy (Stories 12.1, 7.6)', () => {
  it.each(Object.entries(MERCHANT_COPY))('%s passes the tone lint', (_k, v) => {
    const text = render(v);
    expect({ text, violations: lintTone(text) }).toEqual({ text, violations: [] });
  });
});
