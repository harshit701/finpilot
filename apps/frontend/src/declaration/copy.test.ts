import { describe, expect, it } from 'vitest';
import { COPY, GUIDE_QUESTIONS, ago, copyFns } from './copy';

/**
 * Tone lint (Story 7.6, applied to Epic 4 and Story 6.5). Declaration is not
 * assessment: no verdicts, scores, stages, instructions, fault or products.
 */
export const BANNED_TONE =
  /\b(should|must|need to|needs to|have to|failed|failure|fail|behind|overspen\w*|bad|good|great|poor|score\w*|stage\w*|rating|rank\w*|grade\w*|you have not|you haven't|you did not|you didn't|forgot|forget|neglect\w*|careless|lazy|late|warning|alert|urgent|problem|mistake|wrong|invest\w*|mutual fund\w*|sip|ppf|nps|elss|ulip|lic|hdfc|icici|sbi|crypto|stocks?|required|compulsory|mandatory)\b/i;

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => strings(v, out));
  return out;
}

// "nothing is scored" and "never scored" state what the app does not do.
const NEGATED = /(nothing is scored|never scored)/gi;
const lintable = (s: string) => s.replace(NEGATED, '');

describe('declaration copy tone', () => {
  const all = [
    ...strings(COPY),
    ...strings(GUIDE_QUESTIONS),
    copyFns.progress(2, 6),
    copyFns.added('2026-10-01T00:00:00Z'),
    copyFns.updated('2026-10-01T00:00:00Z'),
    copyFns.mayHaveChanged('2026-01-01T00:00:00Z'),
    copyFns.dependants(0),
    copyFns.dependants(1),
    copyFns.dependants(3),
    copyFns.paymentsTotal(1_889_900, 2),
    copyFns.paymentsTotal(1_800_000, 1),
    copyFns.removeLabel('Rent'),
    copyFns.editLabel('Rent'),
    copyFns.coverValue('YES'),
    copyFns.coverValue('NO'),
    copyFns.coverValue('UNSURE'),
    copyFns.completenessHide('month'),
    copyFns.completenessExplain,
  ];

  it('has copy to lint', () => {
    expect(all.length).toBeGreaterThan(60);
  });

  it.each(all.map((s) => [s]))('contains no banned wording: %s', (text) => {
    expect(lintable(text)).not.toMatch(BANNED_TONE);
  });

  it('every question explains why it is asked and says nothing about being required', () => {
    for (const q of GUIDE_QUESTIONS) {
      expect(q.why.length).toBeGreaterThan(30);
      expect(q.title).not.toMatch(/\*/);
    }
  });

  it('never marks a question with an asterisk', () => {
    expect(all.some((s) => s.includes('*'))).toBe(false);
  });

  it('describes age without implying fault', () => {
    expect(ago('2026-01-01T00:00:00Z', Date.parse('2026-12-01T00:00:00Z'))).toBe('11 months ago');
    expect(copyFns.mayHaveChanged('2026-01-01T00:00:00Z')).toContain('may have changed');
  });
});
