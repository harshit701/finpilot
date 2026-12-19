/**
 * Money is integer paise at every layer (Story 3.6). Nothing here, or
 * anywhere that handles a monetary value, uses floating point.
 */

/** ₹1,00,00,00,00,000 (1e11 rupees) in paise: well inside a BigInt column and JS safe integers. */
export const MAX_AMOUNT_MINOR = 10_000_000_000_000;

/**
 * Integer division with an explicit rounding rule: half away from zero.
 * Averages and proportions go through this rather than inheriting a
 * language default.
 */
export function divideRounded(numerator: number, denominator: number): number {
  if (!Number.isInteger(numerator) || !Number.isInteger(denominator)) {
    throw new RangeError('divideRounded takes integers only.');
  }
  if (denominator === 0) throw new RangeError('Division by zero.');

  const negative = numerator < 0 !== denominator < 0;
  const n = Math.abs(numerator);
  const d = Math.abs(denominator);
  const quotient = Math.floor(n / d);
  const rounded = (n % d) * 2 >= d ? quotient + 1 : quotient;
  // Never -0: it prints as "-0" in some formatters (found by R1 property tests).
  return negative && rounded !== 0 ? -rounded : rounded;
}

/**
 * Splits 100 percent across amounts using the largest-remainder method, in
 * whole integers: each share is the floor of its exact proportion, and the
 * leftover points go to the largest fractional remainders (ties to the
 * earlier entry). The shares always sum to exactly 100.
 */
export function allocateShares(amounts: number[]): number[] {
  const total = amounts.reduce((a, b) => a + BigInt(b), 0n);
  if (total === 0n) return amounts.map(() => 0);

  const exact = amounts.map((a) => BigInt(a) * 100n);
  const floors = exact.map((e) => e / total);
  const remainders = exact.map((e, i) => ({ i, r: e % total }));
  let left = 100 - floors.reduce((a, b) => a + Number(b), 0);

  remainders.sort((x, y) => (x.r === y.r ? x.i - y.i : x.r > y.r ? -1 : 1));
  const shares = floors.map(Number);
  for (const { i } of remainders) {
    if (left <= 0) break;
    shares[i] += 1;
    left -= 1;
  }
  return shares;
}
