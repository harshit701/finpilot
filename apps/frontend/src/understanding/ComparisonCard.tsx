import { useState } from 'react';
import type { CategoryChange, Change, Comparison, DashboardPeriod } from '../api/dashboard';
import { formatPeriodLabel } from '../dates';
import { formatRupees } from '../money';
import { HelpButton } from './ExplainDialog';
import { COPY, describeChange } from './copy';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
/** Categories shown before the rest sit behind "Show all". */
const TOP_CATEGORIES = 5;

function shortDay(date: string) {
  const [, m, d] = date.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

function range(from: string, to: string) {
  return from === to ? shortDay(from) : `${shortDay(from)} to ${shortDay(to)}`;
}

/** What the earlier period is called inside a sentence, such as "than November 2026". */
function previousName(period: DashboardPeriod, c: Comparison): string {
  const [fy, fm] = c.previous.periodFrom.split('-').map(Number);
  let base: string;
  if (period === 'month') base = `${FULL_MONTHS[fm - 1]} ${fy}`;
  else if (period === 'year') base = String(fy);
  else base = formatPeriodLabel('week', c.previous.periodFrom, c.previous.periodTo);
  if (period === 'week') return c.likeForLike ? 'the same stretch of the previous week' : 'the previous week';
  return c.likeForLike ? `the same stretch of ${base}` : base;
}

function Row({ label, change, prev, left }: { label: string; change: Change; prev: string; left?: boolean }) {
  const negative = change.currentMinor < 0;
  return (
    <li className="cmp-row">
      <span className="cmp-label">{label}</span>
      <span className="cmp-now num">{negative ? `−${formatRupees(-change.currentMinor)}` : formatRupees(change.currentMinor)}</span>
      <span className="cmp-text muted">{describeChange(change, prev, left)}</span>
    </li>
  );
}

function CategoryRow({ row, prev }: { row: CategoryChange; prev: string }) {
  let text: string;
  if (row.note) text = row.note;
  else text = describeChange(row, prev);
  return (
    <li className="cmp-row">
      <span className="cmp-label">{row.name}</span>
      <span className="cmp-now num">{formatRupees(row.currentMinor)}</span>
      <span className="cmp-text muted">{text}</span>
    </li>
  );
}

/**
 * Story 6.4. A comparison is shown as numbers and plain sentences only: no
 * colour that grades a change, no arrows, nothing that reads as approval. A
 * comparison that would mean nothing is replaced by a statement of why.
 */
export function ComparisonCard({ period, comparison }: { period: DashboardPeriod; comparison: Comparison }) {
  const [all, setAll] = useState(false);
  const c = comparison;

  if (c.status === 'unavailable') {
    return (
      <section className="card cmp-card" aria-labelledby="cmp-title">
        <h2 id="cmp-title" className="dash-h2">
          {COPY.comparisonHeld}
          <HelpButton contentKey="concept.comparison" label={COPY.helpComparison} />
        </h2>
        {c.message && <p className="muted">{c.message}</p>}
      </section>
    );
  }

  const prev = previousName(period, c);
  const rows = c.categories?.expense ?? [];
  const shown = all ? rows : rows.slice(0, TOP_CATEGORIES);

  return (
    <section className="card cmp-card" aria-labelledby="cmp-title">
      <h2 id="cmp-title" className="dash-h2">
        {COPY.compareHeading}
        <HelpButton contentKey="concept.comparison" label={COPY.helpComparison} />
      </h2>
      <p className="muted cmp-windows">
        {range(c.current.from, c.current.to)} set beside {range(c.previous.from, c.previous.to)}
      </p>
      {c.totals && (
        <ul className="cmp-list">
          <Row label="In" change={c.totals.income} prev={prev} />
          <Row label="Out" change={c.totals.expense} prev={prev} />
          <Row label="Difference" change={c.totals.surplus} prev={prev} left />
        </ul>
      )}
      {c.notes.map((n) => (
        <p key={n} className="muted cmp-note">
          {n}
        </p>
      ))}
      {rows.length > 0 && (
        <>
          <h3 className="cmp-sub">{COPY.compareByCategory}</h3>
          <ul className="cmp-list">
            {shown.map((r) => (
              <CategoryRow key={r.categoryId ?? 'none'} row={r} prev={prev} />
            ))}
          </ul>
          {rows.length > TOP_CATEGORIES && (
            <button type="button" className="link-btn" aria-expanded={all} onClick={() => setAll((v) => !v)}>
              {all ? COPY.showFewerCategories : `${COPY.showAllCategories} (${rows.length})`}
            </button>
          )}
        </>
      )}
    </section>
  );
}
