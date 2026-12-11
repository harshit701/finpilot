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
  helpComparison: 'How comparisons work',
} as const;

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
