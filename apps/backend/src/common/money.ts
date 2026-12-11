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
  return negative ? -rounded : rounded;
}
