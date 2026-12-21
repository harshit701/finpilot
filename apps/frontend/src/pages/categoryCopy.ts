import type { CategoryType, Direction } from '../api/categories';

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
    blurb: 'Money you move between your own accounts, such as a card bill payment. Not counted in In, Out or Difference.',
  },
} as const;

export const KIND_ORDER = ['EXPENSE', 'INCOME', 'INVESTING', 'TRANSFER'] as const;

/**
 * What an entry is, in plain words, for the edit and delete dialogs. Kind
 * comes from the entry's category; an entry with no category keeps the old
 * meaning, so money out reads as spending and money in as income.
 */
export function entryKindLabel(type: CategoryType | undefined, direction: Direction): string {
  switch (type ?? direction) {
    case 'INVESTING':
      // Same way round as History's "Money out" / "Money in" for the same entry.
      return direction === 'EXPENSE'
        ? 'Investing entry, money out (put into investing)'
        : 'Investing entry, money in (taken out of investing)';
    case 'TRANSFER':
      return 'Money moved between your own accounts';
    case 'INCOME':
      return 'Income entry';
    default:
      return 'Spending entry';
  }
}

/** The short form used beside an amount, such as in the delete confirmation. */
export function entryKindShort(type: CategoryType | undefined, direction: Direction): string {
  switch (type ?? direction) {
    case 'INVESTING':
      return 'investing';
    case 'TRANSFER':
      return 'moved between accounts';
    case 'INCOME':
      return 'income';
    default:
      return 'spending';
  }
}
