import type { CompletenessReason, IncomeBasis } from './completeness.logic';

/**
 * Every user-visible sentence of the completeness signal lives here, so tone
 * review (Story 7.6) and the tone-lint test read one file. The signal
 * describes the data, never the person.
 */

export interface CompletenessMessage {
  title: string;
  lines: string[];
  /** Why the note exists, available on demand (principle 6). */
  explain: string;
}

export const COMPLETENESS_TITLE = 'These figures may be incomplete';

export const COMPLETENESS_EXPLAIN =
  'This note compares what is recorded here with what you have told FinPilot, and looks for stretches with no entries. It describes the data, not you. Hiding it only hides it for this period.';

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** 2026-12-03 to "3 Dec". */
export function shortDate(date: string): string {
  return `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;
}

/** Integer paise to "₹1,23,456", Indian grouping, no floating point. */
export function rupees(paise: number): string {
  const whole = Math.floor(paise / 100).toString();
  const rest = paise % 100;
  const last3 = whole.slice(-3);
  const head = whole.slice(0, -3);
  const grouped = head
    ? `${head.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}`
    : last3;
  return `₹${grouped}${rest === 0 ? '' : `.${String(rest).padStart(2, '0')}`}`;
}

function line(reason: CompletenessReason, basis: IncomeBasis): string {
  if (reason.code === 'logging_gap') {
    return `There are ${reason.days} days in a row with no entries, from ${shortDate(reason.from)} to ${shortDate(reason.to)}. That may be a quiet stretch, or entries that are not here yet. Either way, the totals for this period may not include everything.`;
  }
  const spent = rupees(reason.spentMinor);
  const income = rupees(reason.statedMonthlyIncomeMinor);
  if (basis === 'declared_irregular') {
    return `You have said your income varies, so a monthly figure is only a rough guide. Over these ${reason.days} days, ${spent} of spending is recorded, which is well below what the income you described would usually go along with. The totals here may not show everything.`;
  }
  return `Your stated income is ${income} a month, and ${spent} of spending is recorded for these ${reason.days} days. That is well below what that income would usually go along with, so the totals here may not show everything.`;
}

export function buildMessage(
  reasons: CompletenessReason[],
  basis: IncomeBasis,
): CompletenessMessage | null {
  if (reasons.length === 0) return null;
  return {
    title: COMPLETENESS_TITLE,
    lines: reasons.map((r) => line(r, basis)),
    explain: COMPLETENESS_EXPLAIN,
  };
}
