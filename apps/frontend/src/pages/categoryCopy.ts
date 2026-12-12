/** Plain-words lines for the four kinds of category (Story 10.1). */
export const KIND_COPY = {
  EXPENSE: { title: 'Spending', blurb: 'Money you spend. Counted in money spent.' },
  INCOME: { title: 'Income', blurb: 'Money that comes in to you. Counted in money in.' },
  INVESTING: {
    title: 'Investing',
    blurb: 'Money you put into investing, or take back out. Counted on its own, not as spending.',
  },
  TRANSFER: {
    title: 'Transfers',
    blurb: 'Money you move between your own accounts, such as a card bill payment. Not counted in any total.',
  },
} as const;

export const KIND_ORDER = ['EXPENSE', 'INCOME', 'INVESTING', 'TRANSFER'] as const;
