import { CATALOG } from './catalog';
import { lintTone } from './tone-lint';
import { renderTemplate, type TemplateVars } from './template';

/**
 * Story 7.6 as a shipping gate. Every piece of user-facing wording in the
 * catalog is linted in every form it can take: for each combination of its
 * optional (personalised) parts being present or absent, rendered with
 * awkward figures too (zero, negative, very large). A failure here is a
 * failure to ship; the copy is rewritten, never waved through.
 */

const SAMPLE: TemplateVars = {
  // figures
  refMonth: 'November 2026',
  refIn: 6_000_000,
  refOut: 4_500_050,
  refLeft: 1_499_950,
  refIncome: 6_000_000,
  refExpense: 4_500_050,
  usualExpense: 4_500_050,
  usualExpense3: 13_500_150,
  usualExpense6: 27_000_300,
  savings: 9_000_000,
  savingsMonths: '2.0',
  topCategory: 'Groceries',
  topAmount: 1_200_000,
  topShare: 27,
  dependantsText: '2 people depend',
  obligationsTotal: 2_000_000,
  obligationsShare: 33,
  // observations
  category: 'Food & dining',
  amount: 450_000,
  baseline: 250_000,
  difference: 200_000,
  unit: 'month',
  window: '1 Dec to 11 Dec',
  periodName: 'December 2026',
  label: 'Laptop',
  day: '2026-12-04',
  share: 41,
  without: 800_000,
  previous: 1_000_000,
  values: '₹5,000, ₹7,000, ₹9,500, ₹12,000',
  days: 'Saturdays and Sundays',
  expense: 400_000,
  income: 6_000_000,
  entriesText: '12 entries',
  scope: 'Food & dining',
  from: '2026-12-01',
  to: '2026-12-11',
  // comparison
  currentWindow: '1 Dec to 11 Dec',
  previousWindow: '1 Nov to 11 Nov',
  currentDays: 11,
  previousDays: 11,
  earliest: '2026-10-20',
  what: 'money in',
};

const EXTREMES: TemplateVars[] = [
  {},
  {
    refLeft: 0,
    refIn: 0,
    refOut: 0,
    refIncome: 0,
    savings: 0,
    amount: 0,
    baseline: 0,
  },
  {
    refLeft: -1_250_000,
    amount: 99_999_999_999,
    baseline: 1,
    difference: 99_999_999_998,
  },
  { savings: 1, usualExpense: 1, amount: 1, baseline: 100 },
];

function guards(template: string): string[] {
  return [...template.matchAll(/\{\{#if ([A-Za-z0-9_]+)\}\}/g)].map(
    (m) => m[1],
  );
}

function combinations(names: string[]): string[][] {
  const unique = [...new Set(names)];
  const out: string[][] = [];
  for (let mask = 0; mask < 1 << unique.length; mask++) {
    out.push(unique.filter((_, i) => mask & (1 << i)));
  }
  return out;
}

describe('tone review gate (Story 7.6)', () => {
  it('has copy to review', () => {
    expect(CATALOG.length).toBeGreaterThan(20);
    expect(new Set(CATALOG.map((e) => e.key)).size).toBe(CATALOG.length);
  });

  describe.each(CATALOG.map((e) => [e.key, e] as const))(
    '%s',
    (_key, entry) => {
      it('has a clean title and summary', () => {
        expect(lintTone(entry.title)).toEqual([]);
        expect(lintTone(entry.summary ?? '')).toEqual([]);
      });

      it('passes the tone lint in every personalised and general form', () => {
        const names = guards(entry.template);
        expect(names.length).toBeLessThanOrEqual(8);
        let rendered = 0;
        for (const present of combinations(names)) {
          for (const extreme of EXTREMES) {
            const vars: TemplateVars = { ...SAMPLE, ...extreme };
            for (const name of names) {
              if (!present.includes(name)) vars[name] = null;
              else if (vars[name] == null) vars[name] = true;
            }
            // Strict: a bare placeholder with no value is a content bug, not a gap.
            const paragraphs = renderTemplate(entry.template, vars, {
              strict: true,
            });
            for (const p of paragraphs) {
              rendered++;
              expect({ text: p, violations: lintTone(p) }).toEqual({
                text: p,
                violations: [],
              });
              // A person never sees a placeholder, an empty box or a stray identifier.
              expect(p.trim().length).toBeGreaterThan(10);
            }
          }
        }
        expect(rendered).toBeGreaterThan(0);
      });

      it('is readable in well under a minute', () => {
        const words = entry.template
          .replace(/\{\{[^}]*\}\}/g, 'x')
          .split(/\s+/).length;
        expect(words).toBeLessThan(200);
      });
    },
  );

  it('the general form of each concept is complete without any personal figure', () => {
    for (const entry of CATALOG.filter(
      (e) => e.group === 'concepts' || e.group === 'essentials',
    )) {
      const paragraphs = renderTemplate(entry.template, {}, { strict: false });
      expect(paragraphs.join(' ').length).toBeGreaterThan(80);
      expect(lintTone(paragraphs.join(' '))).toEqual([]);
    }
  });

  describe('the lint itself catches what the review checklist forbids', () => {
    const bad: [string, string][] = [
      ['directive', 'You should build an emergency fund.'],
      ['directive', 'It is important to save more.'],
      ['imperative-start', 'Save the difference each month.'],
      ['imperative-start', 'First note. Reduce your food spending.'],
      ['directive-target', 'Ideally keep six months aside.'],
      ['evaluative', 'Your spending was too high.'],
      ['evaluative', 'That is a bad month.'],
      ['evaluative', 'You are behind on savings.'],
      ['evaluative', 'Good job, you are on track.'],
      ['evaluative', 'You overspent on food.'],
      ['product', 'Consider a mutual fund or an ELSS.'],
      ['product', 'A fixed deposit with HDFC.'],
      ['stage-language', 'Stage 1: build a buffer. Step 2: invest.'],
      ['stage-language', 'You have completed 2 of 3 items on the checklist.'],
      ['visual-approval', 'Spending ↑ 20%'],
      ['placeholder', 'You have {{amount}} left.'],
    ];
    it.each(bad)('flags %s: "%s"', (rule, text) => {
      expect(lintTone(text).map((v) => v.rule)).toContain(rule);
    });

    const good = [
      'In November, ₹60,000 came in and ₹45,000 went out, which leaves ₹15,000.',
      'An emergency buffer is money set aside for things that cannot be planned.',
      'Food spending was ₹4,500 so far this month, against about ₹2,500 usually.',
    ];
    it.each(good)('passes plain description: "%s"', (text) => {
      expect(lintTone(text)).toEqual([]);
    });
  });
});
