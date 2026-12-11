import { divideRounded } from '../common/money';

/**
 * Pure arithmetic for the period comparison (Story 6.4). Nothing here
 * evaluates: a change is a number with a sign, never "good" or "bad".
 */

export type ChangeState =
  /** Both periods have a figure and they differ. */
  | 'changed'
  | 'unchanged'
  /** The previous figure is zero, so no proportion exists. */
  | 'previous_zero';

export interface Change {
  currentMinor: number;
  previousMinor: number;
  /** current minus previous, signed. */
  changeMinor: number;
  /** Whole percent against the previous figure; null whenever it would mislead. */
  changePercent: number | null;
  state: ChangeState;
}

/**
 * `percentable` is false for a figure that can be negative (money left over),
 * where a percentage against a negative or zero base means nothing.
 */
export function changeOf(
  current: number,
  previous: number,
  percentable = true,
): Change {
  const changeMinor = current - previous;
  let state: ChangeState = 'changed';
  if (changeMinor === 0) state = 'unchanged';
  else if (previous === 0) state = 'previous_zero';

  let changePercent: number | null = null;
  const ok = percentable ? previous > 0 : previous > 0 && current >= 0;
  if (ok) changePercent = divideRounded(changeMinor * 100, previous);

  return {
    currentMinor: current,
    previousMinor: previous,
    changeMinor,
    changePercent,
    state,
  };
}

export type CategoryState = 'changed' | 'unchanged' | 'new' | 'none_now';

export interface CategoryChange extends Change {
  categoryId: string | null;
  name: string;
  colour: string | null;
  categoryState: CategoryState;
  /** A plain sentence for a category with no earlier or no current figure. */
  note: string | null;
}

export interface CategoryFigure {
  categoryId: string | null;
  name: string;
  colour: string | null;
  amountMinor: number;
}

/** Joins this period's and the previous period's category figures into one list, largest movement first. */
export function compareCategories(
  current: CategoryFigure[],
  previous: CategoryFigure[],
): Omit<CategoryChange, 'note'>[] {
  const keyOf = (id: string | null) => id ?? '';
  const prevBy = new Map(previous.map((p) => [keyOf(p.categoryId), p]));
  const seen = new Set<string>();
  const rows: Omit<CategoryChange, 'note'>[] = [];

  for (const c of current) {
    const key = keyOf(c.categoryId);
    seen.add(key);
    const p = prevBy.get(key);
    const change = changeOf(c.amountMinor, p?.amountMinor ?? 0);
    rows.push({
      ...change,
      categoryId: c.categoryId,
      name: c.name,
      colour: c.colour,
      categoryState: !p
        ? 'new'
        : change.state === 'unchanged'
          ? 'unchanged'
          : 'changed',
    });
  }
  for (const p of previous) {
    const key = keyOf(p.categoryId);
    if (seen.has(key)) continue;
    rows.push({
      ...changeOf(0, p.amountMinor),
      categoryId: p.categoryId,
      name: p.name,
      colour: p.colour,
      categoryState: 'none_now',
    });
  }
  // The largest movement first; name then id keep the order repeatable.
  return rows.sort(
    (a, b) =>
      Math.abs(b.changeMinor) - Math.abs(a.changeMinor) ||
      a.name.localeCompare(b.name) ||
      (a.categoryId ?? '').localeCompare(b.categoryId ?? ''),
  );
}

export type UnavailableReason =
  | 'no_earlier_data'
  | 'history_starts_mid_period'
  | 'previous_period_empty'
  | 'too_little_data'
  | 'too_few_entries';

/** Entries needed in both periods before a comparison is worth showing. */
export const MIN_ENTRIES_TO_COMPARE = 3;

export interface Sufficiency {
  earliestDate: string | null;
  previousFrom: string;
  previousTo: string;
  previousCount: number;
  currentCount: number;
}

/**
 * Decides whether a comparison would be meaningful, and if not, why. The
 * first matching reason wins; each is stated to the person as a fact about
 * the data, never as something they did or failed to do.
 */
export function whyUnavailable(s: Sufficiency): UnavailableReason | null {
  if (!s.earliestDate || s.earliestDate > s.previousTo)
    return 'no_earlier_data';
  // History that starts part-way through the earlier period would be set
  // against a window that is partly empty for no reason that matters.
  if (s.earliestDate > s.previousFrom) return 'history_starts_mid_period';
  if (s.previousCount === 0) return 'previous_period_empty';
  if (s.previousCount < MIN_ENTRIES_TO_COMPARE) return 'too_little_data';
  if (s.currentCount < MIN_ENTRIES_TO_COMPARE) return 'too_few_entries';
  return null;
}
