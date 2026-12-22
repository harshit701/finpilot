import type { GoalRange, Projection } from '../api/goals';
import { formatMonthYear } from '../pages/goalCopy';

/** Stories 12.5 and 12.6 interface copy. Every string passes the tone lint (Story 7.6). */
export const WHATIF_COPY = {
  title: 'What if…',
  intro: 'Change one figure and see what it would mean. Nothing here is saved.',
  kindLabel: 'What to change',
  kinds: {
    category: 'Spending in a category',
    income: 'Money in each month',
    oneOff: 'A one-off amount',
  },
  categoryLabel: 'Category',
  amountLabel: 'Amount',
  monthlyMore: 'More each month',
  monthlyLess: 'Less each month',
  oneOffOut: 'Going out',
  oneOffIn: 'Coming in',
  show: 'Show the what-if',
  working: 'Working it out…',
  label: 'This is a what-if. No entry or goal changes.',
  thinBase: 'These figures rest on fewer than three months of entries, so they say less than they will later.',
  unavailable: 'The what-if could not be worked out just now. Nothing has changed.',
  noGoals: 'There are no active goals to show against this.',
} as const;

const months = (n: number) => `${n} ${n === 1 ? 'month' : 'months'}`;

export function moneyLeftLine(base: string | null, scenario: string | null): string {
  if (base === null || scenario === null) return 'A monthly figure appears once there are three full months of entries.';
  return `Money left in a typical month: ${base} now, ${scenario} in this what-if.`;
}

/** Story 12.6: the range, with its basis in words. */
export function rangeText(r: GoalRange): string | null {
  switch (r.kind) {
    case 'REACHED':
      return null;
    case 'NOT_ENOUGH_HISTORY':
      return `A date range appears once there are three full months of entries. There ${r.monthsAvailable === 1 ? 'is 1' : `are ${r.monthsAvailable}`} so far.`;
    case 'NOT_WITHIN_RANGE':
      return `If the coming months look like the last ${months(r.monthsUsed)}, this would take more than 50 years.`;
    case 'RANGE': {
      const basis = `If the coming months look like the last ${months(r.monthsUsed)}`;
      if (r.latestMonth === null) {
        return `${basis}, this could be reached from ${formatMonthYear(r.earliestMonth)}, or more than 50 years from now.`;
      }
      if (r.latestMonth === r.earliestMonth) {
        return `${basis}, this could be reached around ${formatMonthYear(r.earliestMonth)}.`;
      }
      return `${basis}, this could be reached between ${formatMonthYear(r.earliestMonth)} and ${formatMonthYear(r.latestMonth)}.`;
    }
  }
}

/** One side of a what-if for one goal, in words. */
export function goalSideText(p: Projection, r?: GoalRange): string {
  if (r && r.kind === 'RANGE') {
    return r.latestMonth === null
      ? `from ${formatMonthYear(r.earliestMonth)}`
      : r.latestMonth === r.earliestMonth
        ? `around ${formatMonthYear(r.earliestMonth)}`
        : `between ${formatMonthYear(r.earliestMonth)} and ${formatMonthYear(r.latestMonth)}`;
  }
  switch (p.kind) {
    case 'REACHED':
      return 'already reached';
    case 'INSUFFICIENT_HISTORY':
      return 'no date yet, as there are fewer than three months of entries';
    case 'NO_SURPLUS':
      return 'no date, as nothing is left in a typical month';
    case 'PROJECTED':
      return p.projectedMonth ? `around ${formatMonthYear(p.projectedMonth)}` : 'more than 50 years from now';
  }
}

export function goalWhatIfLine(name: string, now: string, then: string): string {
  return `${name}: ${now} now; ${then} in this what-if.`;
}
