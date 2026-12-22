/** Story 12.1 interface copy. Every string here passes the tone lint (Story 7.6). */
export const MERCHANT_COPY = {
  remembered: (category: string) => `Last time you filed this under ${category}.`,
  useRemembered: 'Use it',
  usingRemembered: (category: string) => `Filed under ${category}, as last time.`,
  askTitle: 'Use this category for this merchant from now on?',
  askBody: (merchant: string, category: string) =>
    `Next time an entry from ${merchant} comes in, FinPilot can offer ${category}. Entries you already have stay as they are.`,
  askYes: 'Yes, from now on',
  askNo: 'Only this entry',
  importFromMemory: (category: string) => `You filed this merchant under ${category} before`,
} as const;
