import fc from 'fast-check';
import { allocateShares, divideRounded, MAX_AMOUNT_MINOR } from './money';

/**
 * R1 Money invariants: property tests. Each property runs against hundreds
 * of generated inputs, so a rounding slip shows up even on values nobody
 * thought to write down by hand.
 */

/** Reference rounding in BigInt: half away from zero. */
function referenceDivide(n: bigint, d: bigint): bigint {
  const negative = n < 0n !== d < 0n;
  const an = n < 0n ? -n : n;
  const ad = d < 0n ? -d : d;
  const q = an / ad;
  const r = an % ad;
  const rounded = r * 2n >= ad ? q + 1n : q;
  return negative ? -rounded : rounded;
}

const amount = fc.integer({ min: 0, max: MAX_AMOUNT_MINOR });
const signedAmount = fc.integer({
  min: -MAX_AMOUNT_MINOR,
  max: MAX_AMOUNT_MINOR,
});
const divisor = fc
  .integer({ min: -100_000, max: 100_000 })
  .filter((d) => d !== 0);

describe('R1 money invariants: divideRounded', () => {
  it('matches exact BigInt division rounded half away from zero', () => {
    fc.assert(
      fc.property(signedAmount, divisor, (n, d) => {
        expect(divideRounded(n, d)).toBe(
          Number(referenceDivide(BigInt(n), BigInt(d))),
        );
      }),
    );
  });

  it('always returns an integer, and negating the numerator negates the result', () => {
    fc.assert(
      fc.property(signedAmount, divisor, (n, d) => {
        const out = divideRounded(n, d);
        expect(Number.isInteger(out)).toBe(true);
        expect(divideRounded(-n, d) + 0).toBe(-out + 0);
      }),
    );
  });

  it('is never more than half a unit away from the exact quotient', () => {
    fc.assert(
      fc.property(signedAmount, divisor, (n, d) => {
        const out = BigInt(divideRounded(n, d));
        // |out*d - n| <= |d|/2, in integers: 2*|out*d - n| <= |d|
        const diff = out * BigInt(d) - BigInt(n);
        const absDiff = diff < 0n ? -diff : diff;
        const absD = d < 0 ? -BigInt(d) : BigInt(d);
        expect(2n * absDiff <= absD).toBe(true);
      }),
    );
  });

  it('rejects non-integers and division by zero instead of guessing', () => {
    expect(() => divideRounded(1.5, 2)).toThrow(RangeError);
    expect(() => divideRounded(1, 0)).toThrow(RangeError);
  });
});

describe('R1 money invariants: allocateShares', () => {
  const amounts = fc.array(amount, { minLength: 1, maxLength: 30 });

  it('sums to exactly 100 whenever there is any money, and to 0 when there is none', () => {
    fc.assert(
      fc.property(amounts, (list) => {
        const shares = allocateShares(list);
        const total = shares.reduce((a, b) => a + b, 0);
        const any = list.some((a) => a > 0);
        expect(total).toBe(any ? 100 : 0);
      }),
    );
  });

  it('gives each share the floor or the ceiling of its exact percentage', () => {
    fc.assert(
      fc.property(amounts, (list) => {
        const sum = list.reduce((a, b) => a + BigInt(b), 0n);
        fc.pre(sum > 0n);
        allocateShares(list).forEach((share, i) => {
          const exact100 = BigInt(list[i]) * 100n;
          const floor = exact100 / sum;
          const exact = exact100 % sum === 0n;
          expect(BigInt(share) >= floor).toBe(true);
          expect(BigInt(share) <= (exact ? floor : floor + 1n)).toBe(true);
        });
      }),
    );
  });

  it('never gives a smaller amount a bigger share than a larger one', () => {
    fc.assert(
      fc.property(amounts, (list) => {
        const shares = allocateShares(list);
        for (let i = 0; i < list.length; i++) {
          for (let j = 0; j < list.length; j++) {
            if (list[i] > list[j]) {
              expect(shares[i]).toBeGreaterThanOrEqual(shares[j]);
            }
          }
        }
      }),
    );
  });

  it('gives a zero amount a zero share and keeps the order of entries', () => {
    fc.assert(
      fc.property(amounts, (list) => {
        const shares = allocateShares(list);
        expect(shares).toHaveLength(list.length);
        list.forEach((a, i) => {
          if (a === 0) expect(shares[i]).toBe(0);
        });
      }),
    );
  });
});
