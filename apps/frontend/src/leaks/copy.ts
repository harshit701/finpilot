/** Story 12.4 interface copy. Facts only, no advice, no "you could save" (tone lint, Story 7.6). */
export const LEAK_COPY = {
  title: 'Charges and possible repeats',
  showEntries: 'Show the entries',
  hideEntries: 'Hide the entries',
  hideLine: 'Hide this line',
  hidden: 'Hidden. It stays hidden unless something new appears.',
} as const;

export function chargesLine(total: string, count: number): string {
  return `${total} of bank charges in the last 12 months, across ${count} ${count === 1 ? 'entry' : 'entries'}.`;
}

export function doubleLine(amount: string, merchant: string, first: string, second: string): string {
  return `Two entries of ${amount} for ${merchant}, on ${first} and ${second}. They may be one payment recorded twice, or two separate payments.`;
}
