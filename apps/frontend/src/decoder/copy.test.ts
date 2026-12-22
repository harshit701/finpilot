import { describe, expect, it } from 'vitest';
import { DECODER_COPY } from './copy';
import { lintTone } from '../understanding/toneLint';

describe('decoder copy (Stories 12.3, 7.6)', () => {
  it.each(Object.entries(DECODER_COPY))('%s passes the tone lint', (_k, v) => {
    const text = typeof v === 'function' ? v('BIL') : v;
    expect({ text, violations: lintTone(text) }).toEqual({ text, violations: [] });
  });
});
