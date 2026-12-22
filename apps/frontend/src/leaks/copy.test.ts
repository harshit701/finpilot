import { describe, expect, it } from 'vitest';
import { chargesLine, doubleLine, LEAK_COPY } from './copy';
import { lintTone } from '../understanding/toneLint';

describe('money leaks copy (Stories 12.4, 7.6)', () => {
  const all = [
    ...Object.values(LEAK_COPY),
    chargesLine('₹236', 2),
    chargesLine('₹118', 1),
    doubleLine('₹499', 'netflix', 'Sun, 1 Nov', 'Tue, 3 Nov'),
  ];
  it.each(all)('%s passes the tone lint', (text) => {
    expect({ text, violations: lintTone(text) }).toEqual({ text, violations: [] });
    expect(text).not.toMatch(/could save|avoid|cut/i);
  });
});
