import { describe, expect, it } from 'vitest';
import { COPY } from './copy';
import { DATE_FORMAT_LABELS, exampleDate, percent, sizeLabel } from './format';

/**
 * Tone lint (Story 7.6). Words that read as a verdict, a command or an alarm
 * are not allowed in import copy: the screens describe what happened and what
 * the options are, and never judge the person or their file.
 */
const BANNED =
  /\b(should|must|need to|needs to|have to|has to|ought|wrong|bad|invalid|illegal|failed|failure|fails|error|errors|warning|oops|unfortunately|careful|mistake|mistakes|blame|fault|stupid|careless|irresponsible|overspen\w*|wasted?|urgent|immediately|always|never)\b/i;

function collect(value: unknown, out: string[]) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => collect(v, out));
  else if (typeof value === 'function') {
    for (const arg of ['csv', 1, 3]) {
      try {
        const fn = value as (...a: unknown[]) => unknown;
        collect(fn(...Array(fn.length).fill(arg)), out);
      } catch {
        // A copy function that needs a particular argument shape is skipped
        // for that probe; the other probes still cover it.
      }
    }
  } else if (value && typeof value === 'object') {
    Object.values(value).forEach((v) => collect(v, out));
  }
}

const allCopy = (() => {
  const out: string[] = [];
  collect(COPY, out);
  collect(Object.values(DATE_FORMAT_LABELS), out);
  return out;
})();

describe('import copy tone', () => {
  it('collected a meaningful amount of copy', () => {
    expect(allCopy.length).toBeGreaterThan(60);
  });

  it.each(allCopy.map((s) => [s]))('has no verdict or alarm language: %s', (text) => {
    expect(text).not.toMatch(BANNED);
    expect(text).not.toMatch(/!/);
    // No shouting: every capitalised word is a name or an acronym we mean.
    const shouted = text.match(/\b[A-Z]{4,}\b/g)?.filter((w) => !['XLSX'].includes(w));
    expect(shouted ?? []).toEqual([]);
  });
});

describe('format helpers', () => {
  it('writes both readings of an ambiguous date in words', () => {
    expect(exampleDate('03/04/2026', 'DMY')).toBe('3 Apr 2026');
    expect(exampleDate('03/04/2026', 'MDY')).toBe('4 Mar 2026');
    expect(exampleDate('13/04/2026', 'MDY')).toBeNull();
    expect(exampleDate('31/02/2026', 'DMY')).toBeNull();
    expect(exampleDate('hello', 'DMY')).toBeNull();
  });

  it('labels sizes and clamps progress', () => {
    expect(sizeLabel(5 * 1024 * 1024)).toBe('5 MB');
    expect(sizeLabel(2048)).toBe('2 KB');
    expect(percent(0.456)).toBe(46);
    expect(percent(2)).toBe(100);
    expect(percent(Number.NaN)).toBe(0);
  });
});

describe('result summary wording', () => {
  it('reports what was added in the past tense, not as still to add', () => {
    expect(COPY.sumAdded(1)).toBe('1 entry added');
    expect(COPY.sumAdded(3)).toBe('3 entries added');
    expect(COPY.sumAdded(3)).not.toMatch(/to add/);
  });

  it('says an undone import was added and then removed', () => {
    expect(COPY.sumRemoved(1)).toBe('1 entry added, then removed by undo');
    expect(COPY.sumRemoved(3)).toBe('3 entries added, then removed by undo');
  });
});
