import {
  addMonths,
  buildBasis,
  completenessSignals,
  buildConnection,
  buildProgress,
  buildProjection,
  ceilDiv,
  compareToTarget,
  explore,
  median,
  type BasisMonth,
  type CategorySpend,
} from './goal-math';

const m = (
  month: string,
  surplus: number,
  over: Partial<BasisMonth> = {},
): BasisMonth => ({
  month,
  incomeMinor: Math.max(surplus, 0) + 500_000,
  expenseMinor: 500_000 + Math.max(-surplus, 0),
  surplusMinor: surplus,
  incomeCount: 3,
  expenseCount: 9,
  ...over,
});

const three = (a: number, b: number, c: number) => [
  m('2026-09', a),
  m('2026-10', b),
  m('2026-11', c),
];

describe('integer helpers', () => {
  it('ceilDiv rounds up exactly, never via floats', () => {
    expect(ceilDiv(10, 5)).toBe(2);
    expect(ceilDiv(11, 5)).toBe(3);
    expect(ceilDiv(1, 1_000_000)).toBe(1);
    expect(ceilDiv(0, 7)).toBe(0);
    expect(ceilDiv(9_007_199_254_740_000, 3)).toBe(3_002_399_751_580_000);
    expect(() => ceilDiv(1, 0)).toThrow(RangeError);
  });

  it('median is the middle value', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([2_000_000, -500, 2_100_000])).toBe(2_000_000);
    expect(median([1, 2, 3, 4])).toBe(2);
  });

  it('addMonths crosses year ends', () => {
    expect(addMonths('2026-12-12', 1)).toBe('2027-01');
    expect(addMonths('2026-12-12', 13)).toBe('2028-01');
    expect(addMonths('2026-01-31', 0)).toBe('2026-01');
    expect(addMonths('2026-03-01', 24)).toBe('2028-03');
  });
});

describe('buildProgress (Story 8.2)', () => {
  const base = { observedFrom: '2026-12-01', observedTo: '2026-12-12' };

  it('adds positive observed surplus to the declared starting point', () => {
    const p = buildProgress({
      ...base,
      targetMinor: 18_000_000,
      declaredMinor: 4_000_000,
      observedSurplusMinor: 250_000,
    });
    expect(p.savedMinor).toBe(4_250_000);
    expect(p.remainingMinor).toBe(13_750_000);
    expect(p.percentComplete).toBe(23); // 23.6 rounds down
    expect(p.reached).toBe(false);
  });

  it('never takes a negative observed surplus off the declared amount', () => {
    const p = buildProgress({
      ...base,
      targetMinor: 1_000_000,
      declaredMinor: 400_000,
      observedSurplusMinor: -900_000,
    });
    expect(p.savedMinor).toBe(400_000);
    expect(p.observedSurplusMinor).toBe(-900_000);
    expect(p.percentComplete).toBe(40);
  });

  it('treats a target below the saved amount as reached', () => {
    const p = buildProgress({
      ...base,
      targetMinor: 100_000,
      declaredMinor: 500_000,
      observedSurplusMinor: 0,
    });
    expect(p.reached).toBe(true);
    expect(p.remainingMinor).toBe(0);
    expect(p.percentComplete).toBe(100);
  });

  it('only says 100 when it is exactly reached', () => {
    const almost = buildProgress({
      ...base,
      targetMinor: 10_000_000_000,
      declaredMinor: 9_999_999_999,
      observedSurplusMinor: 0,
    });
    expect(almost.percentComplete).toBe(99);
    expect(almost.reached).toBe(false);
  });

  it('stays exact at the largest amounts', () => {
    const p = buildProgress({
      ...base,
      targetMinor: 10_000_000_000_000,
      declaredMinor: 3_333_333_333_333,
      observedSurplusMinor: 0,
    });
    expect(p.percentComplete).toBe(33);
  });
});

describe('buildBasis', () => {
  it('has no typical value until three completed months exist', () => {
    const b = buildBasis([m('2026-10', 100), m('2026-11', 200)], '2026-10-01');
    expect(b.typicalMinor).toBeNull();
    expect(b.monthsAvailable).toBe(2);
  });

  it('takes the middle month so one unusual month does not swing it', () => {
    const b = buildBasis(three(2_000_000, 9_900_000, 2_100_000), '2026-01-01');
    expect(b.typicalMinor).toBe(2_100_000);
  });

  it('flags months with no income or no spending, and a mid-month start', () => {
    const b = buildBasis(
      [
        m('2026-09', 100, { incomeCount: 0 }),
        m('2026-10', 100, { expenseCount: 0 }),
        m('2026-11', 100),
      ],
      '2026-09-14',
    );
    expect(b.mayBeIncomplete).toBe(true);
    expect(b.incompleteReasons).toEqual(
      expect.arrayContaining([
        'NO_INCOME_IN_MONTH',
        'NO_SPENDING_IN_MONTH',
        'HISTORY_STARTS_MID_MONTH',
      ]),
    );
  });

  it('raises nothing for a complete picture', () => {
    const b = buildBasis(three(100, 200, 300), '2026-09-01');
    expect(b.mayBeIncomplete).toBe(false);
  });
});

describe('buildProjection (Story 8.2)', () => {
  const today = '2026-12-12';
  const proj = (remaining: number, months: BasisMonth[]) =>
    buildProjection({
      remainingMinor: remaining,
      basis: buildBasis(months, '2026-01-01'),
      today,
    });

  it('projects from observed months: remaining over the typical month, rounded up', () => {
    const p = proj(13_750_000, three(2_000_000, 2_100_000, 1_900_000));
    expect(p).toMatchObject({
      kind: 'PROJECTED',
      typicalMinor: 2_000_000,
      monthsNeeded: 7, // 6.875 -> 7
      projectedMonth: '2027-07',
      volatile: false,
    });
  });

  it('is built only from the supplied observed months, not from any asserted income', () => {
    const a = proj(1_000_000, three(500_000, 500_000, 500_000));
    const b = proj(1_000_000, three(500_000, 500_000, 500_000));
    expect(a).toEqual(b);
    expect(a).toMatchObject({ kind: 'PROJECTED', monthsNeeded: 2 });
  });

  it('withdraws the projection when the typical month has nothing left', () => {
    expect(proj(1_000_000, three(0, 0, 0))).toEqual({
      kind: 'NO_SURPLUS',
      typicalMinor: 0,
    });
    expect(proj(1_000_000, three(-300_000, -100_000, 200_000))).toEqual({
      kind: 'NO_SURPLUS',
      typicalMinor: -100_000,
    });
  });

  it('says there is too little history rather than guessing', () => {
    expect(proj(1_000_000, [m('2026-11', 900_000)])).toEqual({
      kind: 'INSUFFICIENT_HISTORY',
      monthsAvailable: 1,
      monthsRequired: 3,
    });
    expect(proj(1_000_000, [])).toMatchObject({
      kind: 'INSUFFICIENT_HISTORY',
      monthsAvailable: 0,
    });
  });

  it('reports a range when the months differ a lot', () => {
    const p = proj(6_000_000, three(500_000, 2_000_000, 3_000_000));
    expect(p).toMatchObject({
      kind: 'PROJECTED',
      volatile: true,
      monthsNeeded: 3,
      range: { fastestMonths: 2, slowestMonths: 12 },
    });
  });

  it('has an open-ended range when a month had nothing left', () => {
    const p = proj(6_000_000, three(-100_000, 2_000_000, 3_000_000));
    expect(p).toMatchObject({
      kind: 'PROJECTED',
      volatile: true,
      range: { fastestMonths: 2, slowestMonths: null },
    });
  });

  it('does not state a date that would be meaningless', () => {
    const p = proj(10_000_000_000_000, three(100, 100, 100));
    expect(p).toMatchObject({
      kind: 'PROJECTED',
      distant: true,
      projectedMonth: null,
    });
  });

  it('a goal that is already reached has no projection to make', () => {
    expect(proj(0, three(1, 2, 3))).toEqual({ kind: 'REACHED' });
  });

  it('a single unusual month moves the typical value by at most one position', () => {
    const calm = proj(6_000_000, three(2_000_000, 2_000_000, 2_000_000));
    const spike = proj(6_000_000, three(2_000_000, 2_000_000, 90_000_000));
    expect(calm).toMatchObject({ typicalMinor: 2_000_000 });
    expect(spike).toMatchObject({ typicalMinor: 2_000_000, monthsNeeded: 3 });
  });
});

describe('compareToTarget', () => {
  const projected = (projectedMonth: string | null) =>
    ({
      kind: 'PROJECTED',
      typicalMinor: 1,
      monthsNeeded: 1,
      projectedMonth,
      distant: projectedMonth === null,
      volatile: false,
      range: { fastestMonths: 1, slowestMonths: 1 },
    }) as const;

  it('states the relation as information', () => {
    expect(compareToTarget(projected('2027-01'), '2027-06-30')).toBe(
      'PROJECTED_BEFORE',
    );
    expect(compareToTarget(projected('2027-06'), '2027-06-01')).toBe(
      'PROJECTED_SAME_MONTH',
    );
    expect(compareToTarget(projected('2027-09'), '2027-06-30')).toBe(
      'PROJECTED_AFTER',
    );
    expect(compareToTarget(projected(null), '2027-06-30')).toBe(
      'PROJECTED_AFTER',
    );
  });

  it('says nothing without a date or without a projection', () => {
    expect(compareToTarget(projected('2027-01'), null)).toBeNull();
    expect(
      compareToTarget({ kind: 'NO_SURPLUS', typicalMinor: 0 }, '2027-01-01'),
    ).toBeNull();
  });
});

describe('explore', () => {
  const today = '2026-12-12';
  it('moves the monthly amount by exactly what was asked', () => {
    const base = explore({
      remainingMinor: 6_000_000,
      typicalMinor: 2_000_000,
      changeMinor: 0,
      today,
    });
    const more = explore({
      remainingMinor: 6_000_000,
      typicalMinor: 2_000_000,
      changeMinor: 1_000_000,
      today,
    });
    expect(base).toMatchObject({ kind: 'PROJECTED', monthsNeeded: 3 });
    expect(more).toMatchObject({
      kind: 'PROJECTED',
      adjustedMinor: 3_000_000,
      monthsNeeded: 2,
      projectedMonth: '2027-02',
    });
  });

  it('says so when the chosen amount leaves nothing each month', () => {
    expect(
      explore({
        remainingMinor: 6_000_000,
        typicalMinor: 2_000_000,
        changeMinor: -2_000_000,
        today,
      }),
    ).toEqual({ kind: 'NO_SURPLUS_AT_AMOUNT', adjustedMinor: 0 });
  });

  it('does not guess without history', () => {
    expect(
      explore({
        remainingMinor: 6_000_000,
        typicalMinor: null,
        changeMinor: 100,
        today,
      }),
    ).toEqual({ kind: 'INSUFFICIENT_HISTORY' });
  });
});

describe('buildConnection (Story 8.3)', () => {
  const basis = buildBasis(
    three(2_000_000, 2_000_000, 2_000_000),
    '2026-01-01',
  );
  const projection = buildProjection({
    remainingMinor: 6_000_000,
    basis,
    today: '2026-12-12',
  });
  const spend = (
    name: string,
    totalMinor: number,
    defaultKey: string | null = null,
    categoryId: string | null = name,
  ): CategorySpend => ({ categoryId, name, defaultKey, totalMinor });

  it('states each category as an exact monthly average', () => {
    const c = buildConnection({
      projection,
      remainingMinor: 6_000_000,
      basis,
      spend: [
        spend('Food & dining', 1_260_000), // 420,000 a month
        spend('Shopping', 450_001), // 150,000.33 -> 150,000
        spend('Groceries', 900_000),
      ],
    });
    expect(c).not.toBeNull();
    expect(c!.categories).toEqual([
      {
        categoryId: 'Food & dining',
        name: 'Food & dining',
        averageMonthlyMinor: 420_000,
      },
      {
        categoryId: 'Groceries',
        name: 'Groceries',
        averageMonthlyMinor: 300_000,
      },
      {
        categoryId: 'Shopping',
        name: 'Shopping',
        averageMonthlyMinor: 150_000,
      },
    ]);
  });

  it('states the shift per thousand rupees as exact arithmetic', () => {
    const c = buildConnection({
      projection,
      remainingMinor: 6_000_000,
      basis,
      spend: [spend('Food & dining', 1_260_000)],
    });
    // 60,000 / 20,000 = 3.0 months; 60,000 / 21,000 = 2.857 -> 2.9; shift 0.1
    // in tenths: 30 - 29 = 1
    expect(c!.perThousandShiftTenths).toBe(1);
  });

  it('leaves out rent, loans and insurance, and uncategorised spending', () => {
    const c = buildConnection({
      projection,
      remainingMinor: 6_000_000,
      basis,
      spend: [
        spend('Rent', 5_400_000, 'rent'),
        spend('Loans & EMIs', 3_000_000, 'loans_emis'),
        spend('Insurance', 900_000, 'insurance'),
        spend('Uncategorised', 2_000_000, null, null),
        spend('Food & dining', 1_260_000, 'food_dining'),
      ],
    });
    expect(c!.categories.map((x) => x.name)).toEqual(['Food & dining']);
  });

  it('omits trivial categories, and returns nothing rather than filler', () => {
    expect(
      buildConnection({
        projection,
        remainingMinor: 6_000_000,
        basis,
        spend: [spend('Subscriptions', 90_000)], // 30,000 a month
      }),
    ).toBeNull();
  });

  it('omits a category that is a small share of all spending', () => {
    const c = buildConnection({
      projection,
      remainingMinor: 6_000_000,
      basis,
      spend: [
        spend('Groceries', 30_000_000), // 10,000,000 a month
        spend('Personal care', 300_000), // 100,000 a month = 1% of spending
      ],
    });
    expect(c!.categories.map((x) => x.name)).toEqual(['Groceries']);
  });

  it('relates nothing when there is no timeline to relate to', () => {
    const noSurplus = buildBasis(three(0, 0, 0), '2026-01-01');
    const p = buildProjection({
      remainingMinor: 6_000_000,
      basis: noSurplus,
      today: '2026-12-12',
    });
    expect(
      buildConnection({
        projection: p,
        remainingMinor: 6_000_000,
        basis: noSurplus,
        spend: [spend('Food & dining', 1_260_000)],
      }),
    ).toBeNull();
  });

  it('shows at most three categories, largest first', () => {
    const c = buildConnection({
      projection,
      remainingMinor: 6_000_000,
      basis,
      spend: ['A', 'B', 'C', 'D'].map((n, i) => spend(n, 600_000 * (i + 1))),
    });
    expect(c!.categories.map((x) => x.name)).toEqual(['D', 'C', 'B']);
  });
});

describe('completenessSignals (Story 8.2 reads Story 6.5)', () => {
  const raised = (codes: string[]) => ({
    status: 'may_be_incomplete',
    reasons: codes.map((code) => ({ code })),
  });

  it('turns a raised signal into reasons the goal can state', () => {
    expect(
      completenessSignals([
        raised(['spending_low_against_income']),
        raised(['logging_gap', 'spending_low_against_income']),
      ]).sort(),
    ).toEqual(['LOGGING_GAP', 'SPENDING_LOW_AGAINST_INCOME']);
  });

  it('adds nothing when nothing was raised, and does not claim completeness', () => {
    expect(
      completenessSignals([
        { status: 'no_signal', reasons: [] },
        { status: 'not_assessed', reasons: [] },
      ]),
    ).toEqual([]);
  });

  it('marks the basis as possibly incomplete from a signal alone', () => {
    const months = [m('2026-09', 100), m('2026-10', 200), m('2026-11', 300)];
    const clean = buildBasis(months, '2026-09-01');
    expect(clean.mayBeIncomplete).toBe(false);

    const flagged = buildBasis(months, '2026-09-01', ['LOGGING_GAP']);
    expect(flagged.mayBeIncomplete).toBe(true);
    expect(flagged.incompleteReasons).toEqual(['LOGGING_GAP']);
    // The figures themselves are unchanged: it is disclosed, not adjusted.
    expect(flagged.typicalMinor).toBe(clean.typicalMinor);
  });
});
