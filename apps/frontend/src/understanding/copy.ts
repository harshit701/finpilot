import { formatRupees } from '../money';
import type { Change } from '../api/dashboard';

/**
 * Short interface wording for the understanding layer and the period
 * comparison. Anything that explains a concept, or states what a person's own
 * data shows, comes from the server's content store instead (Story 7.1);
 * what lives here is labels and the plain arithmetic phrasing of a change.
 * Every string is run through the tone lint in copy.test.ts (Story 7.6).
 */
export const COPY = {
  observationsHeading: 'Worth noticing',
  seeEntries: 'See the entries',
  explainThis: 'Explain this',
  hide: 'Hide',
  hidden: 'Hidden. It will not come back for this period.',
  stopSuggesting: 'I know this one already',
  stopped: 'Understood. It stays in Learn whenever you want it.',
  moreInLearn: 'More in Learn',
  close: 'Close',
  loadingExplanation: 'Loading the explanation…',
  explanationUnavailable: 'This explanation is not available right now. It is still in Learn when it is back.',
  compareHeading: 'Compared with before',
  compareByCategory: 'By category',
  showAllCategories: 'Show all',
  showFewerCategories: 'Show fewer',
  comparisonHeld: 'No comparison here',
  was: 'before',
  now: 'now',
  helpIn: 'What does In mean?',
  helpOut: 'What does Out mean?',
  helpDifference: 'What does Difference mean?',
  helpBreakdown: 'What do the shares mean?',
  helpInvesting: 'What does put into investing mean?',
  helpTransfers: 'What does moved between accounts mean?',
  putIntoInvesting: 'Money into investing',
  takenOutOfInvesting: 'Money out of investing',
  keptAsCash: 'Kept as cash',
  helpComparison: 'How comparisons work',

  // Learn (Stories 7.2, 7.4, 7.5). Read at any time, in any order; no progress.
  learnTitle: 'Learn',
  learnIntro: 'Short, plain explanations. Read any of them, in any order, whenever you like.',
  essentialsHeading: 'Often put in place before investing',
  conceptsHeading: 'The ideas under your numbers',
  tagNew: 'New',
  tagUpdated: 'Updated',
  learnFooter: 'What you have read is kept on your account, so it looks the same on every device.',
  learnUnavailable: 'The list could not load. Check your connection and try again.',
  tryAgain: 'Load it again',

  // Empty and sparse dashboard states (Story 6.6).
  firstRunTitle: 'Nothing recorded yet',
  firstRunBody:
    'Once you add what you spend and receive, this page shows where it went, by week, month or year. You can begin with a single entry, whenever you like.',
  addEntry: 'Add an entry',
  importFile: 'Or bring in a file from your bank',
} as const;

/** Heading for a period that holds nothing, while other periods do. */
/** The one quiet line about money moved between the person's own accounts. */
export function transferLine(amount: string): string {
  return `${amount} was moved between your own accounts. It is not counted in the figures above.`;
}

export function emptyPeriodTitle(period: string): string {
  return `Nothing recorded in this ${period}`;
}

/**
 * A period with nothing in it is not the same as a person with nothing at all:
 * it says so, says where the first entry is, and states the absence as a fact.
 */
export function emptyPeriodBody(period: string, label: string, firstEntry: string | null): string {
  const first = firstEntry ? ` Your first entry is from ${firstEntry}.` : '';
  return `There are no entries for ${label}.${first} Use the arrows to look at another ${period}, or add an entry.`;
}

/**
 * A change as plain arithmetic: how much, more or less, and the proportion
 * when one exists. Never colour, never an arrow, never a verdict. `unit` is
 * "more"/"less" for amounts and "left" variants for money left over.
 */
export function describeChange(change: Change, previousLabel: string, left = false): string {
  if (change.state === 'unchanged') return `No difference from ${previousLabel}`;
  if (change.state === 'previous_zero' && change.note) return change.note;
  const amount = formatRupees(Math.abs(change.changeMinor));
  const direction = change.changeMinor > 0 ? 'more' : 'less';
  const word = left ? `${direction} left` : direction;
  const pct = change.changePercent === null ? '' : ` (${Math.abs(change.changePercent)}%)`;
  return `${amount} ${word} than ${previousLabel}${pct}`;
}
