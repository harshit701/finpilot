import { describe, expect, it } from 'vitest';
import type { Basis, Goal, Projection } from '../api/goals';
import {
  STATIC,
  allCopyFor,
  explorationText,
  formatLongDate,
  formatMonthYear,
  projectionText,
  signedRupees,
  tenthsPhrase,
} from './goalCopy';

/**
 * Tone lint (Story 7.6). Goals copy states facts. These patterns are the
 * words that turn a fact into a verdict, an instruction, a celebration or an
 * alarm; none may appear anywhere a goal can show text.
 */
const BANNED = [
  /\bshould(n't)?\b/i,
  /\bmust\b/i,
  /\bneed(s)? to\b/i,
  /\bhave to\b/i,
  /\byou could\b/i,
  /\byou can (save|cut|reduce)\b/i,
  /\b(cut|cutting|reduce|reducing|avoid|stop|skip)\b/i,
  /\b(waste|wasteful|discretionary|unnecessary|avoidable|splurge|overspen[dt]|indulg)\w*/i,
  /\b(behind|ahead of schedule|on track|off track|slipping|lagging|falling short)\b/i,
  /\b(fail|failed|failing|failure|missed|overdue|late|delay(ed)?)\b/i,
  /\b(congrat\w*|great|well done|awesome|amazing|hooray|celebrat\w*|nice work|good job|keep it up|proud)\b/i,
  /\b(warning|alert|danger|risk|urgent|unfortunately|sadly|worry|worried|bad|poor|only)\b/i,
  /!/,
];

const lint = (text: string) => BANNED.filter((re) => re.test(text)).map(String);

const month = (m: string, surplus: number, counts = 5) => ({
  month: m,
  incomeMinor: Math.max(surplus, 0) + 100_000,
  expenseMinor: 100_000 + Math.max(-surplus, 0),
  surplusMinor: surplus,
  incomeCount: counts,
  expenseCount: counts,
});

const basis = (surpluses: number[], extra: Partial<Basis> = {}): Basis => ({
  months: surpluses.map((s, i) => month(`2026-${String(8 + i).padStart(2, '0')}`, s)),
  monthsAvailable: surpluses.length,
  monthsRequired: 3,
  typicalMinor: surpluses.length >= 3 ? [...surpluses].sort((a, b) => a - b)[1] : null,
  mayBeIncomplete: false,
  incompleteReasons: [],
  ...extra,
});

function goal(over: Partial<Goal> = {}, projection: Projection | null = null): Goal {
  return {
    id: 'g1',
    name: 'Emergency fund',
    targetAmountMinor: 18_000_000,
    savedAmountMinor: 4_000_000,
    targetDate: null,
    targetDatePassed: false,
    note: null,
    status: 'ACTIVE',
    progress: {
      declaredMinor: 4_000_000,
      observedSurplusMinor: 250_000,
      savedMinor: 4_250_000,
      remainingMinor: 13_750_000,
      percentComplete: 23,
      reached: false,
      observedFrom: '2026-12-01',
      observedTo: '2026-12-12',
    },
    projection,
    targetComparison: null,
    connection: null,
    ...over,
  };
}

const connection = {
  monthsUsed: 3,
  typicalMinor: 2_000_000,
  perThousandShiftTenths: 5,
  categories: [
    { categoryId: 'c1', name: 'Food & dining', averageMonthlyMinor: 420_000 },
    { categoryId: 'c2', name: 'Shopping', averageMonthlyMinor: 150_000 },
  ],
};

/** One goal in every state the screen can describe. */
function fixtures(): { goal: Goal; basis: Basis }[] {
  const steady = basis([2_000_000, 2_100_000, 1_900_000]);
  const proj = (over: Partial<Extract<Projection, { kind: 'PROJECTED' }>> = {}): Projection => ({
    kind: 'PROJECTED',
    typicalMinor: 2_000_000,
    monthsNeeded: 7,
    projectedMonth: '2027-07',
    distant: false,
    volatile: false,
    range: { fastestMonths: 6, slowestMonths: 8 },
    ...over,
  });
  const noProgressBasis = (s: number[]) => basis(s, { mayBeIncomplete: false });
  return [
    { goal: goal({}, proj()), basis: steady },
    { goal: goal({ connection }, proj()), basis: steady },
    { goal: goal({ targetDate: '2028-03-15', targetComparison: 'PROJECTED_BEFORE' }, proj()), basis: steady },
    { goal: goal({ targetDate: '2027-07-30', targetComparison: 'PROJECTED_SAME_MONTH' }, proj()), basis: steady },
    { goal: goal({ targetDate: '2027-01-30', targetComparison: 'PROJECTED_AFTER' }, proj()), basis: steady },
    { goal: goal({ targetDate: '2026-11-01', targetDatePassed: true }, proj()), basis: steady },
    { goal: goal({}, proj({ volatile: true })), basis: basis([100_000, 2_500_000, 2_000_000]) },
    {
      goal: goal({}, proj({ volatile: true, range: { fastestMonths: 5, slowestMonths: null } })),
      basis: basis([0, 2_500_000, 2_000_000]),
    },
    { goal: goal({}, proj({ distant: true, projectedMonth: null, monthsNeeded: 900 })), basis: steady },
    { goal: goal({}, { kind: 'NO_SURPLUS', typicalMinor: 0 }), basis: noProgressBasis([0, 0, 0]) },
    {
      goal: goal({ targetDate: '2028-03-15' }, { kind: 'NO_SURPLUS', typicalMinor: -350_000 }),
      basis: noProgressBasis([-350_000, -100_000, 200_000]),
    },
    { goal: goal({}, { kind: 'INSUFFICIENT_HISTORY', monthsAvailable: 0, monthsRequired: 3 }), basis: basis([]) },
    { goal: goal({}, { kind: 'INSUFFICIENT_HISTORY', monthsAvailable: 1, monthsRequired: 3 }), basis: basis([100]) },
    {
      goal: goal({}, proj()),
      basis: basis([2_000_000, 2_100_000, 1_900_000], {
        mayBeIncomplete: true,
        incompleteReasons: [
          'NO_INCOME_IN_MONTH',
          'NO_SPENDING_IN_MONTH',
          'HISTORY_STARTS_MID_MONTH',
          'SPENDING_LOW_AGAINST_INCOME',
          'LOGGING_GAP',
        ],
      }),
    },
    {
      goal: goal(
        {
          progress: { ...goal().progress, savedMinor: 18_000_000, remainingMinor: 0, percentComplete: 100, reached: true },
        },
        { kind: 'REACHED' },
      ),
      basis: steady,
    },
    {
      goal: goal({ progress: { ...goal().progress, observedSurplusMinor: -90_000 } }, proj()),
      basis: steady,
    },
    { goal: goal({ status: 'COMPLETED' }), basis: steady },
    { goal: goal({ status: 'ABANDONED' }), basis: steady },
  ];
}

describe('goal copy tone lint', () => {
  it('has no directive, evaluative, celebratory or alarming wording in any state', () => {
    const offenders: string[] = [];
    for (const { goal: g, basis: b } of fixtures()) {
      for (const text of allCopyFor(g, b)) {
        const hits = lint(text);
        if (hits.length) offenders.push(`${text}  <- ${hits.join(' ')}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('has no such wording in any fixed string on the screen', () => {
    const offenders = Object.values(STATIC)
      .flatMap((text) => lint(text).map((hit) => `${text}  <- ${hit}`));
    expect(offenders).toEqual([]);
  });

  it('has none in the explore results either', () => {
    const projected = (n: number, month: string | null) => ({
      kind: 'PROJECTED' as const,
      adjustedMinor: 2_000_000,
      monthsNeeded: n,
      projectedMonth: month,
      distant: month === null,
    });
    const texts = [
      explorationText(100_000, projected(7, '2027-07'), projected(6, '2027-06')),
      explorationText(-100_000, projected(7, '2027-07'), projected(8, '2027-08')),
      explorationText(-5_000_000, projected(7, '2027-07'), { kind: 'NO_SURPLUS_AT_AMOUNT', adjustedMinor: -3_000_000 }),
      explorationText(100_000, { kind: 'INSUFFICIENT_HISTORY' }, { kind: 'INSUFFICIENT_HISTORY' }),
    ];
    expect(texts.flatMap(lint)).toEqual([]);
  });

  it('the lint itself catches what it is meant to catch', () => {
    for (const bad of [
      'You should cut back on Food & dining',
      'You are behind on this goal',
      'This goal is overdue',
      'Congratulations!',
      'You could reach this sooner',
      'Discretionary spending',
    ]) {
      expect(lint(bad).length, bad).toBeGreaterThan(0);
    }
  });
});

describe('goal copy facts', () => {
  const g = (p: Projection, over: Partial<Goal> = {}) => goal(over, p);

  it('states no timeline when there is no surplus, and says why plainly', () => {
    const text = projectionText(g({ kind: 'NO_SURPLUS', typicalMinor: -350_000 }), basis([-350_000, -1, 1])).join(' ');
    expect(text).toContain('no money left to project a timeline from');
    expect(text).toContain('−₹3,500');
    expect(text).not.toMatch(/\d+ months \(/);
  });

  it('says there is too little history instead of guessing', () => {
    const text = projectionText(
      g({ kind: 'INSUFFICIENT_HISTORY', monthsAvailable: 1, monthsRequired: 3 }),
      basis([100]),
    ).join(' ');
    expect(text).toContain('not enough history yet');
  });

  it('compares a target date as information', () => {
    const text = projectionText(
      g(
        {
          kind: 'PROJECTED',
          typicalMinor: 2_000_000,
          monthsNeeded: 7,
          projectedMonth: '2027-07',
          distant: false,
          volatile: false,
          range: { fastestMonths: 6, slowestMonths: 8 },
        },
        { targetDate: '2027-01-30', targetComparison: 'PROJECTED_AFTER' },
      ),
      basis([2_000_000, 2_100_000, 1_900_000]),
    ).join(' ');
    expect(text).toContain('Your target date is 30 Jan 2027');
    expect(text).toContain('Jul 2027');
    expect(text).toContain('after your target date');
  });

  it('formats dates and tenths exactly', () => {
    expect(formatLongDate('2028-03-05')).toBe('5 Mar 2028');
    expect(formatMonthYear('2027-07')).toBe('Jul 2027');
    expect(tenthsPhrase(5)).toBe('0.5 months');
    expect(tenthsPhrase(10)).toBe('1 month');
    expect(tenthsPhrase(23)).toBe('2.3 months');
    expect(signedRupees(-12_345)).toBe('−₹123.45');
  });
});
