import fc from 'fast-check';
import type { CategoryType } from '../generated/prisma/client';
import { flowOf, summariseFlows } from './totals';
import { MAX_AMOUNT_MINOR } from '../common/money';

/**
 * R1 Money invariants: every entry lands in exactly one bucket, so the
 * buckets always add up to all the money, and the derived figures on Home
 * follow from the buckets with no hidden adjustments.
 */

const categoryTypes: CategoryType[] = [
  'EXPENSE',
  'INCOME',
  'INVESTING',
  'TRANSFER',
];
const categories = fc.array(fc.constantFrom(...categoryTypes), {
  minLength: 1,
  maxLength: 6,
});

const scenario = categories.chain((types) =>
  fc.record({
    types: fc.constant(types),
    rows: fc.array(
      fc.record({
        direction: fc.constantFrom<'EXPENSE' | 'INCOME'>('EXPENSE', 'INCOME'),
        categoryId: fc.option(
          fc.integer({ min: 0, max: types.length - 1 }).map((i) => `c${i}`),
          { nil: null },
        ),
        // Small enough that 200 of them stay well inside safe integers.
        amountMinor: fc.integer({ min: 1, max: MAX_AMOUNT_MINOR / 1000 }),
      }),
      { maxLength: 200 },
    ),
  }),
);

const typeLookup = (types: CategoryType[]) => (id: string) =>
  types[Number(id.slice(1))];

describe('R1 money invariants: flow totals', () => {
  it('counts each entry in exactly one bucket, so the buckets add up to all the money', () => {
    fc.assert(
      fc.property(scenario, ({ types, rows }) => {
        const t = summariseFlows(rows, typeLookup(types));
        const all = rows.reduce((a, r) => a + r.amountMinor, 0);
        expect(
          t.incomeMinor +
            t.spendingMinor +
            t.investedOutMinor +
            t.investedInMinor +
            t.transferMinor,
        ).toBe(all);
      }),
    );
  });

  it('matches the sum of each entry taken one at a time', () => {
    fc.assert(
      fc.property(scenario, ({ types, rows }) => {
        const lookup = typeLookup(types);
        const whole = summariseFlows(rows, lookup);
        const pieces = rows.map((r) => summariseFlows([r], lookup));
        const add = (k: keyof typeof whole) =>
          pieces.reduce((a, p) => a + p[k], 0);
        for (const k of Object.keys(whole) as (keyof typeof whole)[]) {
          expect(whole[k]).toBe(add(k));
        }
      }),
    );
  });

  it('does not depend on the order of entries', () => {
    fc.assert(
      fc.property(
        scenario.chain((s) =>
          fc.record({
            s: fc.constant(s),
            shuffled: fc.shuffledSubarray(s.rows, { minLength: s.rows.length }),
          }),
        ),
        ({ s, shuffled }) => {
          const lookup = typeLookup(s.types);
          expect(summariseFlows(shuffled, lookup)).toEqual(
            summariseFlows(s.rows, lookup),
          );
        },
      ),
    );
  });

  it('derives Difference, invested net and Kept as cash only from the buckets', () => {
    fc.assert(
      fc.property(scenario, ({ types, rows }) => {
        const t = summariseFlows(rows, typeLookup(types));
        expect(t.differenceMinor).toBe(t.incomeMinor - t.spendingMinor);
        expect(t.investedNetMinor).toBe(t.investedOutMinor - t.investedInMinor);
        expect(t.keptAsCashMinor).toBe(t.differenceMinor - t.investedNetMinor);
      }),
    );
  });

  it('never lets a transfer change spending, income or Difference', () => {
    fc.assert(
      fc.property(
        scenario,
        fc.constantFrom<'EXPENSE' | 'INCOME'>('EXPENSE', 'INCOME'),
        fc.integer({ min: 1, max: 1_000_000_000 }),
        ({ types, rows }, direction, amountMinor) => {
          const withTransfer = [...types, 'TRANSFER' as CategoryType];
          const lookup = typeLookup(withTransfer);
          const before = summariseFlows(rows, lookup);
          const after = summariseFlows(
            [
              ...rows,
              {
                direction,
                categoryId: `c${withTransfer.length - 1}`,
                amountMinor,
              },
            ],
            lookup,
          );
          expect(after.spendingMinor).toBe(before.spendingMinor);
          expect(after.incomeMinor).toBe(before.incomeMinor);
          expect(after.differenceMinor).toBe(before.differenceMinor);
          expect(after.transferMinor).toBe(before.transferMinor + amountMinor);
        },
      ),
    );
  });

  it('treats an uncategorised entry by its direction alone', () => {
    fc.assert(
      fc.property(
        fc.constantFrom<'EXPENSE' | 'INCOME'>('EXPENSE', 'INCOME'),
        (d) => {
          expect(flowOf(d, null)).toBe(d === 'EXPENSE' ? 'spending' : 'income');
          expect(flowOf(d, undefined)).toBe(flowOf(d, null));
        },
      ),
    );
  });
});
