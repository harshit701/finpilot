/** Story 12.3 interface copy. Every string passes the tone lint (Story 7.6). */
export const DECODER_COPY = {
  open: 'What does this mean?',
  hide: 'Hide the explanation',
  loading: 'Looking up the codes…',
  unknown: (code: string) => `We don't have an explanation for ${code} yet.`,
  unavailable: 'The explanation could not load just now. The entry itself is unchanged.',
} as const;
