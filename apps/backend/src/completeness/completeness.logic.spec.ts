import {
  assessCompleteness,
  longestGap,
  type CompletenessInput,
} from './completeness.logic';
import { buildMessage, rupees, shortDate } from './completeness.copy';
import { addDays } from '../common/calendar';

const TODAY = '2026-12-12';

/** A month of history, a stated income of 60,000 and entries on every day. */
function base(overrides: Partial<CompletenessInput> = {}): CompletenessInput {
  const dates: string[] = [];
  for (let d = '2026-12-01'; d <= TODAY; d = addDays(d, 1)) dates.push(d);
  return {
    today: TODAY,
    earliestDate: '2026-11-01',
    window: { from: '2026-12-01', to: TODAY },
    spentMinor: 2_000_000, // 20,000 rupees over 12 days
    activeDates: dates,
    monthlyIncomeMinor: 6_000_000, // 60,000 rupees
    incomeRegularity: 'REGULAR',
    ...overrides,
  };
}

describe('assessCompleteness (Story 6.5)', () => {
  it('raises nothing when spending is plausible and entries are continuous', () => {
    const a = assessCompleteness(base());
    expect(a.status).toBe('no_signal');
    expect(a.reasons).toEqual([]);
  });

  it('raises the signal when spending is far below stated income', () => {
    const a = assessCompleteness(base({ spentMinor: 150_000 }));
    expect(a.status).toBe('may_be_incomplete');
    expect(a.reasons[0]).toMatchObject({
      code: 'spending_low_against_income',
      spentMinor: 150_000,
      days: 12,
    });
  });

  it('raises the signal for an extended stretch with no entries', () => {
    const a = assessCompleteness(
      base({
        activeDates: ['2026-12-01', '2026-12-12'],
        monthlyIncomeMinor: null,
      }),
    );
    expect(a.status).toBe('may_be_incomplete');
    expect(a.reasons).toEqual([
      { code: 'logging_gap', from: '2026-12-02', to: '2026-12-11', days: 10 },
    ]);
  });

  it('a nine day stretch is not mentioned', () => {
    const a = assessCompleteness(
      base({
        activeDates: ['2026-12-01', '2026-12-11', '2026-12-12'],
        monthlyIncomeMinor: null,
      }),
    );
    expect(a.reasons).toEqual([]);
  });

  it('makes no income judgement when no income is declared', () => {
    const a = assessCompleteness(
      base({ monthlyIncomeMinor: null, spentMinor: 100 }),
    );
    expect(a.incomeBasis).toBe('not_declared');
    expect(a.status).toBe('no_signal');
    expect(a.reasons).toEqual([]);
  });

  it('treats an income of 0 as not declared for comparison', () => {
    const a = assessCompleteness(
      base({ monthlyIncomeMinor: 0, spentMinor: 100 }),
    );
    expect(a.incomeBasis).toBe('not_declared');
    expect(a.status).toBe('no_signal');
  });

  it('marks irregular income so wording can differ', () => {
    const a = assessCompleteness(
      base({ incomeRegularity: 'IRREGULAR', spentMinor: 100 }),
    );
    expect(a.incomeBasis).toBe('declared_irregular');
    const regular = buildMessage(
      assessCompleteness(base({ spentMinor: 100 })).reasons,
      'declared_regular',
    )!;
    const irregular = buildMessage(a.reasons, a.incomeBasis)!;
    expect(irregular.lines[0]).not.toEqual(regular.lines[0]);
    expect(irregular.lines[0]).toContain('varies');
  });

  it('a brand-new account with two days of data raises nothing', () => {
    const a = assessCompleteness(
      base({
        earliestDate: '2026-12-11',
        window: { from: '2026-12-11', to: TODAY },
        spentMinor: 100,
        activeDates: ['2026-12-11'],
      }),
    );
    expect(a.status).toBe('not_assessed');
    expect(a.reasons).toEqual([]);
  });

  it('a person with no entries at all raises nothing', () => {
    const a = assessCompleteness(
      base({ earliestDate: null, window: null, activeDates: [] }),
    );
    expect(a.status).toBe('not_assessed');
  });

  it('a window shorter than a week is not assessed', () => {
    const a = assessCompleteness(
      base({
        window: { from: '2026-12-08', to: TODAY },
        activeDates: ['2026-12-08'],
        spentMinor: 0,
      }),
    );
    expect(a.status).toBe('not_assessed');
  });

  it('prorates income by the days in the window, in integers', () => {
    // 12 days of 60,000/month is about 23,671 rupees; 25 percent is about 5,918.
    const just = assessCompleteness(base({ spentMinor: 600_000 }));
    expect(just.reasons).toEqual([]);
    const under = assessCompleteness(base({ spentMinor: 590_000 }));
    expect(under.reasons).toHaveLength(1);
  });
});

describe('longestGap', () => {
  it('counts a leading and a trailing stretch', () => {
    expect(longestGap('2026-12-01', '2026-12-10', ['2026-12-05'])).toEqual({
      from: '2026-12-06',
      to: '2026-12-10',
      days: 5,
    });
  });
  it('returns the whole window when nothing is recorded', () => {
    expect(longestGap('2026-12-01', '2026-12-03', [])?.days).toBe(3);
  });
});

describe('completeness copy', () => {
  it('formats rupees with Indian grouping from integer paise', () => {
    expect(rupees(6_000_000)).toBe('₹60,000');
    expect(rupees(12_345_678)).toBe('₹1,23,456.78');
    expect(shortDate('2026-12-03')).toBe('3 Dec');
  });
});

/**
 * Tone lint (Story 7.6 applied to this signal): the wording must describe
 * the data, never the person, and never instruct, grade or name products.
 */
export const BANNED_TONE =
  /\b(should|must|need to|needs to|have to|failed|failure|fail|behind|overspen\w*|overspend\w*|bad|good|great|poor|score\w*|stage\w*|rating|rank\w*|grade\w*|you have not|you haven't|you did not|you didn't|forgot|forget|neglect\w*|careless|lazy|late|warning|alert|urgent|problem|mistake|wrong|invest\w*|mutual fund\w*|sip|ppf|nps|elss|ulip|lic|hdfc|icici|sbi|crypto|stocks?)\b/i;

describe('completeness tone lint', () => {
  const reasons = [
    {
      code: 'spending_low_against_income' as const,
      spentMinor: 150_000,
      statedMonthlyIncomeMinor: 6_000_000,
      days: 12,
    },
    {
      code: 'logging_gap' as const,
      from: '2026-12-02',
      to: '2026-12-11',
      days: 10,
    },
  ];
  for (const basis of ['declared_regular', 'declared_irregular'] as const) {
    it(`copy for ${basis} contains no banned wording and no second person fault`, () => {
      const m = buildMessage(reasons, basis)!;
      const all = [m.title, ...m.lines, m.explain];
      for (const text of all) {
        expect(text).not.toMatch(BANNED_TONE);
      }
    });
  }
});
