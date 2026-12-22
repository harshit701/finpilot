/** Stories 12.7 and 12.8 interface copy. Every string passes the tone lint (Story 7.6). */
export const LESSON_COPY = {
  label: 'From your own entries',
  /** Why this lesson appeared, stated as a fact about the person's data. */
  because: {
    first_investing_entry: 'You recorded money going into investing.',
    first_transfer: 'You recorded a transfer.',
    first_month_spent_more_than_in: 'In a recent month, more went out than came in.',
    health_cover_unsure: 'You said you are not sure about health cover.',
  } as Record<string, string>,
  helped: 'This helped',
  helpedThanks: 'Thanks. That is noted.',
  close: 'Close',
} as const;
