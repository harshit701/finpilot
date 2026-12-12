import { describe, expect, it } from 'vitest';
import { COPY } from './copy';
import { lintTone } from '../understanding/toneLint';

/** Tone lint (Story 7.6) for the privacy screens: plain statements, no pressure. */
describe('privacy copy tone', () => {
  const all = Object.values(COPY).map((v) => (typeof v === 'function' ? v('12 Dec 2026') : v));

  it('has no directive, evaluative or product wording', () => {
    for (const text of all) {
      expect(lintTone(text), text).toEqual([]);
    }
  });

  it('asks for the exact confirmation word that the server requires', () => {
    expect(COPY.deleteLabel).toContain('DELETE');
  });
});
