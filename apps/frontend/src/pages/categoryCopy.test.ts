import { describe, expect, it } from 'vitest';
import { KIND_COPY } from './categoryCopy';
import { lintTone } from '../understanding/toneLint';

describe('category kind copy tone', () => {
  it('has no directive, evaluative or product wording', () => {
    for (const { title, blurb } of Object.values(KIND_COPY)) {
      expect(lintTone(title), title).toEqual([]);
      expect(lintTone(blurb), blurb).toEqual([]);
    }
  });
});
