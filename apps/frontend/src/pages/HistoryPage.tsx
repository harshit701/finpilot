import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ApiError } from '../api/client';
import { listCategories, type Category, type Direction } from '../api/categories';
import {
  listTransactions,
  restoreTransaction,
  type Transaction,
  type TransactionFilter,
  type TransactionKind,
  type TransactionSort,
} from '../api/transactions';
import { EditTransactionDialog } from '../components/EditTransactionDialog';
import { Toast, type ToastData } from '../components/Toast';
import { dayLabel, formatDay } from '../dates';
import { useEntry } from '../entry/EntryContext';
import { formatRupees, parseAmount } from '../money';
import { COPY } from '../understanding/copy';
import { DatePicker } from '../components/DatePicker';
import { Select } from '../components/Select';
import { filterCategoryOptions } from '../components/categoryOptions';

const PAGE_SIZE = 30;
const DEFAULT_SORT: TransactionSort = 'date_desc';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/**
 * What the Kind filter offers. It follows the category's kind, so Spending
 * leaves out investing and transfers and matches Home's Out (QA D3).
 */
const KINDS: { value: TransactionKind; label: string; chip: string }[] = [
  { value: 'spending', label: 'Spending', chip: 'Spending only' },
  { value: 'income', label: 'Income', chip: 'Income only' },
  { value: 'investing', label: 'Investing', chip: 'Investing only' },
  { value: 'transfer', label: 'Transfers', chip: 'Transfers only' },
];
const SORTS: { value: TransactionSort; label: string }[] = [
  { value: 'date_desc', label: 'Newest first' },
  { value: 'date_asc', label: 'Oldest first' },
  { value: 'amount_desc', label: 'Largest amount first' },
  { value: 'amount_asc', label: 'Smallest amount first' },
];

/** What the URL asks for, already checked. Nothing here has touched the API yet. */
interface Query {
  from: string;
  to: string;
  /** Still read from older links (observations); the Kind filter sets `kind`. */
  direction: Direction | '';
  kind: TransactionKind | '';
  /** A category id, "none" for uncategorised, or '' for any. */
  category: string;
  minText: string;
  maxText: string;
  q: string;
  sort: TransactionSort;
  /** Messages for things the person typed that cannot be sent as they are. */
  problems: { dates?: string; min?: string; max?: string; range?: string };
  min: number | null;
  max: number | null;
  filter: TransactionFilter;
}

/** An empty or zero minimum is fine ("no lower limit"); parseAmount rejects zero, so handle it first. */
function readAmount(text: string, allowZero: boolean): { paise: number | null; problem?: string } {
  if (text === '') return { paise: null };
  if (allowZero && /^[\s₹,]*0+(\.0{1,2})?\s*$/.test(text)) return { paise: 0 };
  const parsed = parseAmount(text);
  return parsed.ok ? { paise: parsed.paise } : { paise: null, problem: parsed.message };
}

function readQuery(params: URLSearchParams): Query {
  const dateParam = (key: string) => {
    const v = params.get(key) ?? '';
    return DATE_RE.test(v) ? v : '';
  };
  const from = dateParam('from');
  const to = dateParam('to');
  const dir = (params.get('direction') ?? '').toUpperCase();
  const direction: Direction | '' = dir === 'EXPENSE' || dir === 'INCOME' ? dir : '';
  const kind = KINDS.find((k) => k.value === params.get('kind'))?.value ?? '';
  const category = params.get('category') ?? '';
  const minText = (params.get('min') ?? '').trim();
  const maxText = (params.get('max') ?? '').trim();
  const q = (params.get('q') ?? '').trim();
  const sortParam = params.get('sort');
  const sort = SORTS.find((s) => s.value === sortParam)?.value ?? DEFAULT_SORT;

  const problems: Query['problems'] = {};
  if (from && to && from > to) {
    problems.dates = 'The end date is before the start date. Choose an end date on or after the start.';
  }
  const min = readAmount(minText, true);
  const max = readAmount(maxText, false);
  if (min.problem) problems.min = `Lowest amount: ${min.problem}`;
  if (max.problem) problems.max = `Highest amount: ${max.problem}`;
  if (min.paise !== null && max.paise !== null && min.paise > max.paise) {
    problems.range = 'The lowest amount is higher than the highest amount.';
  }

  const filter: TransactionFilter = { sort };
  if (from) filter.from = from;
  if (to) filter.to = to;
  if (direction) filter.direction = direction;
  if (kind) filter.kind = kind;
  if (category === 'none') filter.uncategorised = true;
  else if (category) filter.categoryId = category;
  if (min.paise !== null) filter.minAmountMinor = min.paise;
  if (max.paise !== null) filter.maxAmountMinor = max.paise;
  if (q) filter.q = q;

  return { from, to, direction, kind, category, minText, maxText, q, sort, problems, min: min.paise, max: max.paise, filter };
}

/** A text box whose value reaches the URL only after the person pauses typing. */
function useDebouncedField(urlValue: string, commit: (value: string) => void, delay = 300) {
  const [local, setLocal] = useState(urlValue);
  const pushed = useRef(urlValue);
  const commitRef = useRef(commit);
  useEffect(() => {
    commitRef.current = commit;
  });

  // Back/forward or "Clear all" changed the URL: follow it.
  useEffect(() => {
    if (urlValue !== pushed.current) {
      pushed.current = urlValue;
      setLocal(urlValue);
    }
  }, [urlValue]);

  useEffect(() => {
    const next = local.trim();
    if (next === urlValue) return;
    const timer = setTimeout(() => {
      pushed.current = next;
      commitRef.current(next);
    }, delay);
    return () => clearTimeout(timer);
  }, [local, urlValue, delay]);

  return [local, setLocal] as const;
}

const isDesktop = () => {
  try {
    return window.matchMedia('(min-width: 900px)').matches;
  } catch {
    return false;
  }
};

export function HistoryPage() {
  const { openEntry, entryVersion } = useEntry();
  const [params, setParams] = useSearchParams();
  const paramsKey = params.toString();
  const query = useMemo(() => readQuery(new URLSearchParams(paramsKey)), [paramsKey]);
  const hasProblems = Object.keys(query.problems).length > 0;

  const [items, setItems] = useState<Transaction[]>([]);
  const [total, setTotal] = useState(0);
  const [sum, setSum] = useState({ incomeMinor: 0, expenseMinor: 0, investedNetMinor: 0 });
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [fetching, setFetching] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesLoaded, setCategoriesLoaded] = useState(false);

  const [panelOpen, setPanelOpen] = useState(isDesktop);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [toast, setToast] = useState<ToastData | null>(null);

  // Responses from an older query or reload must never overwrite newer ones.
  const seq = useRef(0);
  const toastId = useRef(0);

  const names = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);
  const types = useMemo(() => new Map(categories.map((c) => [c.id, c.type])), [categories]);

  const refreshCategories = useCallback(() => {
    return listCategories()
      .then((res) => {
        setCategories(res.items);
        setCategoriesLoaded(true);
      })
      .catch(() => {
        // Names fall back to "Uncategorised"; the list itself still works.
      });
  }, []);

  useEffect(() => {
    void refreshCategories();
  }, [refreshCategories, entryVersion]);

  // Page 1 is refetched whenever the filters change or an entry is saved.
  useEffect(() => {
    if (hasProblems) return;
    const mine = ++seq.current;
    setFetching(true);
    listTransactions(query.filter, 1, PAGE_SIZE)
      .then((res) => {
        if (mine !== seq.current) return;
        setItems(res.items);
        setTotal(res.total);
        setSum(res.sum);
        setPage(1);
        setStatus('ready');
        setFetching(false);
      })
      .catch(() => {
        if (mine !== seq.current) return;
        setStatus('error');
        setFetching(false);
      });
  }, [query, hasProblems, entryVersion, reloadTick]);

  const reload = useCallback(() => setReloadTick((n) => n + 1), []);

  const showMore = async () => {
    const mine = seq.current;
    setLoadingMore(true);
    try {
      const next = await listTransactions(query.filter, page + 1, PAGE_SIZE);
      if (mine !== seq.current) return;
      setItems((current) => {
        const seen = new Set(current.map((t) => t.id));
        return [...current, ...next.items.filter((t) => !seen.has(t.id))];
      });
      setTotal(next.total);
      setSum(next.sum);
      setPage(page + 1);
    } catch {
      setToast({ id: ++toastId.current, message: 'More entries could not load. Try again.' });
    } finally {
      setLoadingMore(false);
    }
  };

  /** After an edit or delete the list stays as it is, but the figures come from the server again. */
  const refreshTotals = useCallback(() => {
    const mine = seq.current;
    listTransactions(query.filter, 1, 1)
      .then((res) => {
        if (mine !== seq.current) return;
        setTotal(res.total);
        setSum(res.sum);
      })
      .catch(() => {
        // The next full load corrects the figures.
      });
  }, [query]);

  // ---- URL updates ----
  const update = useCallback(
    (patch: Record<string, string | null>, replace = false) => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          for (const [key, value] of Object.entries(patch)) {
            if (value) next.set(key, value);
            else next.delete(key);
          }
          return next;
        },
        { replace },
      );
    },
    [setParams],
  );

  const [qText, setQText] = useDebouncedField(query.q, (v) => update({ q: v || null }, true));
  const [minText, setMinText] = useDebouncedField(query.minText, (v) => update({ min: v || null }, true));
  const [maxText, setMaxText] = useDebouncedField(query.maxText, (v) => update({ max: v || null }, true));

  const clearFilters = () => {
    setParams((current) => {
      const next = new URLSearchParams();
      const sort = current.get('sort');
      if (sort) next.set('sort', sort);
      return next;
    });
  };

  // ---- Active filters, shown as removable chips ----
  const categoryMissing =
    categoriesLoaded && query.category !== '' && query.category !== 'none' && !names.has(query.category);

  const chips = useMemo(() => {
    const out: { key: string; label: string; remove: () => void }[] = [];
    if (query.from || query.to) {
      const label =
        query.from && query.to
          ? `${formatDay(query.from)} to ${formatDay(query.to)}`
          : query.from
            ? `From ${formatDay(query.from)}`
            : `Up to ${formatDay(query.to)}`;
      out.push({ key: 'dates', label, remove: () => update({ from: null, to: null }) });
    }
    if (query.direction) {
      out.push({
        key: 'direction',
        label: query.direction === 'INCOME' ? 'Money in only' : 'Money out only',
        remove: () => update({ direction: null }),
      });
    }
    if (query.kind) {
      out.push({
        key: 'kind',
        label: KINDS.find((k) => k.value === query.kind)?.chip ?? 'Kind',
        remove: () => update({ kind: null }),
      });
    }
    if (query.category) {
      const label =
        query.category === 'none'
          ? 'Uncategorised'
          : categoryMissing
            ? 'Deleted category'
            : (names.get(query.category) ?? 'Category');
      out.push({ key: 'category', label, remove: () => update({ category: null }) });
    }
    if (query.minText || query.maxText) {
      const lo = query.min !== null ? formatRupees(query.min) : query.minText;
      const hi = query.max !== null ? formatRupees(query.max) : query.maxText;
      const label =
        query.minText && query.maxText ? `${lo} to ${hi}` : query.minText ? `At least ${lo}` : `At most ${hi}`;
      out.push({
        key: 'amount',
        label,
        remove: () => {
          setMinText('');
          setMaxText('');
          update({ min: null, max: null });
        },
      });
    }
    if (query.q) {
      out.push({
        key: 'q',
        label: `Search: "${query.q}"`,
        remove: () => {
          setQText('');
          update({ q: null });
        },
      });
    }
    return out;
  }, [query, names, categoryMissing, update, setMinText, setMaxText, setQText]);

  const filtersActive = chips.length > 0;
  // The Search box sits outside the panel, so the badge counts only what is inside it.
  const panelCount = chips.filter((c) => c.key !== 'q').length;

  // ---- Edit / delete / undo ----
  const handleSaved = (updated: Transaction) => {
    setEditing(null);
    setItems((current) => {
      const next = current.map((t) => (t.id === updated.id ? updated : t));
      // A new date can move the row to a different day; keep date order tidy.
      if (query.sort === 'date_desc') return [...next].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
      if (query.sort === 'date_asc') return [...next].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      return next;
    });
    refreshTotals();
  };

  const undo = (id: string) => {
    setToast(null);
    restoreTransaction(id)
      .then(() => {
        reload();
        setToast({ id: ++toastId.current, message: 'Entry restored.' });
      })
      .catch((err: unknown) => {
        let message = 'That could not be undone. Check your connection and try again.';
        if (err instanceof ApiError && err.status === 410) message = 'The time to undo this has passed.';
        else if (err instanceof ApiError && err.status === 404) message = 'That entry could not be found.';
        // The entry's import was reversed meanwhile; the server says so plainly.
        else if (err instanceof ApiError && err.status === 409) message = err.message;
        setToast({ id: ++toastId.current, message });
      });
  };

  const handleDeleted = (txn: Transaction) => {
    setEditing(null);
    setItems((current) => current.filter((t) => t.id !== txn.id));
    setTotal((n) => Math.max(0, n - 1));
    refreshTotals();
    setToast({
      id: ++toastId.current,
      message: 'Entry deleted.',
      actionLabel: 'Undo',
      onAction: () => undo(txn.id),
    });
  };

  const handleGone = () => {
    setEditing(null);
    reload();
    setToast({ id: ++toastId.current, message: 'That entry no longer exists, so the list was refreshed.' });
  };

  // ---- Display ----
  const dateSorted = query.sort === 'date_desc' || query.sort === 'date_asc';
  const groups = useMemo(() => {
    const out: { date: string; rows: Transaction[] }[] = [];
    for (const t of items) {
      const last = out[out.length - 1];
      if (last && last.date === t.date) last.rows.push(t);
      else out.push({ date: t.date, rows: [t] });
    }
    return out;
  }, [items]);

  const dismissToast = useCallback(() => setToast(null), []);

  const kindAllows = (k: TransactionKind) => query.kind === '' || query.kind === k;
  const showSpent =
    kindAllows('spending') &&
    query.direction !== 'INCOME' &&
    (query.kind === 'spending' || query.direction === 'EXPENSE' || sum.expenseMinor > 0);
  const showReceived =
    kindAllows('income') &&
    query.direction !== 'EXPENSE' &&
    (query.kind === 'income' || query.direction === 'INCOME' || sum.incomeMinor > 0);

  const renderRow = (t: Transaction, showDate: boolean) => {
    const title = t.categoryId ? (names.get(t.categoryId) ?? 'Uncategorised') : 'Uncategorised';
    // Investing and transfers are not spending or income, so the row says so.
    const type = t.categoryId ? types.get(t.categoryId) : undefined;
    const kindTag = type === 'INVESTING' ? 'Investing' : type === 'TRANSFER' ? 'Moved between your accounts' : null;
    const sub = [kindTag, showDate ? formatDay(t.date) : null, t.note].filter(Boolean).join(' · ');
    return (
      <button key={t.id} type="button" className="txn-row txn-row-btn" onClick={() => setEditing(t)}>
        <span className="txn-main">
          <span className="txn-title">
            <span className="sr-only">Edit entry: </span>
            {title}
          </span>
          {sub && <span className="txn-sub">{sub}</span>}
        </span>
        <span className={`txn-amount num ${t.direction === 'INCOME' ? 'income' : ''}`}>
          <span className="sr-only">{t.direction === 'INCOME' ? 'Money in ' : 'Money out '}</span>
          {t.direction === 'INCOME' ? '+' : '−'}
          {formatRupees(t.amountMinor)}
        </span>
      </button>
    );
  };

  const problemMessages = Object.values(query.problems);

  return (
    <div className="page-pad">
      <h1>History</h1>

      <div className="field history-search">
        <label htmlFor="history-search">Search notes</label>
        <input
          id="history-search"
          type="search"
          autoComplete="off"
          placeholder="Search your notes"
          value={qText}
          onChange={(e) => setQText(e.target.value)}
        />
      </div>

      <div className="filter-bar">
        <button
          type="button"
          className="filter-toggle"
          aria-expanded={panelOpen}
          aria-controls="filter-panel"
          onClick={() => setPanelOpen((v) => !v)}
        >
          Filters
          {panelCount > 0 && (
            <span className="filter-badge">
              <span aria-hidden="true">{panelCount}</span>
              <span className="sr-only"> ({panelCount} active)</span>
            </span>
          )}
        </button>
        {filtersActive && (
          <button type="button" className="link-btn" onClick={clearFilters}>
            Clear all
          </button>
        )}
      </div>

      <div id="filter-panel" className="card filter-panel" hidden={!panelOpen}>
        <div className="field">
          <span className="field-label" id="filter-dates-label">
            Dates
          </span>
          <div className="filter-pair" role="group" aria-labelledby="filter-dates-label">
            <div>
              <label htmlFor="filter-from">From</label>
              <DatePicker
                id="filter-from"
                clearable
                value={query.from}
                max={query.to || undefined}
                onChange={(v) => update({ from: v || null })}
              />
            </div>
            <div>
              <label htmlFor="filter-to">To</label>
              <DatePicker
                id="filter-to"
                clearable
                value={query.to}
                min={query.from || undefined}
                onChange={(v) => update({ to: v || null })}
              />
            </div>
          </div>
          {query.problems.dates && (
            <p className="field-error" role="alert">
              {query.problems.dates}
            </p>
          )}
        </div>

        <div className="field">
          <span className="field-label" id="filter-kind-label">
            Kind
          </span>
          <div className="seg-toggle seg-toggle-wrap" role="group" aria-labelledby="filter-kind-label">
            <button
              type="button"
              aria-pressed={query.kind === '' && query.direction === ''}
              onClick={() => update({ kind: null, direction: null })}
            >
              All
            </button>
            {KINDS.map((k) => (
              <button
                key={k.value}
                type="button"
                aria-pressed={query.kind === k.value && query.direction === ''}
                onClick={() => update({ kind: k.value, direction: null })}
              >
                {k.label}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label htmlFor="filter-category">Category</label>
          <Select
            id="filter-category"
            value={query.category}
            onChange={(v) => update({ category: v || null })}
            options={[
              { value: '', label: 'All categories' },
              { value: 'none', label: 'Uncategorised' },
              ...(categoryMissing ? [{ value: query.category, label: 'Deleted category' }] : []),
              ...filterCategoryOptions(categories),
            ]}
          />
        </div>

        <div className="field">
          <span className="field-label" id="filter-amount-label">
            Amount (₹)
          </span>
          <div className="filter-pair" role="group" aria-labelledby="filter-amount-label">
            <div>
              <label htmlFor="filter-min">Lowest</label>
              <input
                id="filter-min"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0"
                value={minText}
                aria-invalid={query.problems.min || query.problems.range ? true : undefined}
                onChange={(e) => setMinText(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="filter-max">Highest</label>
              <input
                id="filter-max"
                inputMode="decimal"
                autoComplete="off"
                placeholder="No limit"
                value={maxText}
                aria-invalid={query.problems.max || query.problems.range ? true : undefined}
                onChange={(e) => setMaxText(e.target.value)}
              />
            </div>
          </div>
          {[query.problems.min, query.problems.max, query.problems.range].filter(Boolean).map((m) => (
            <p key={m} className="field-error" role="alert">
              {m}
            </p>
          ))}
        </div>

        <div className="field">
          <label htmlFor="filter-sort">Order</label>
          <Select
            id="filter-sort"
            value={query.sort}
            onChange={(v) => update({ sort: v === DEFAULT_SORT ? null : v })}
            options={SORTS.map((s) => ({ value: s.value, label: s.label }))}
          />
        </div>
      </div>

      {filtersActive && (
        <ul className="filter-chips" aria-label="Active filters">
          {chips.map((c) => (
            <li key={c.key}>
              <button type="button" className="chip filter-chip" aria-label={`Remove filter: ${c.label}`} onClick={c.remove}>
                {c.label} <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {problemMessages.length > 0 && (
        <p className="form-error">
          {problemMessages[0]} The list below is not updated until this is fixed.
        </p>
      )}

      {status === 'loading' && !hasProblems && <p className="muted history-status" role="status">Loading your entries…</p>}

      {status === 'error' && (
        <div className="card" style={{ marginTop: 16 }}>
          <p>Your entries could not load. Check your connection and try again.</p>
          <button type="button" className="link-btn" onClick={reload}>
            Try again
          </button>
        </div>
      )}

      {status === 'ready' && (
        <div aria-busy={fetching} className={fetching ? 'history-results is-fetching' : 'history-results'}>
          {total > 0 && (
            <p className="history-summary" aria-live="polite">
              <b>{total === 1 ? '1 entry' : `${total} entries`}</b>
              {filtersActive ? (total === 1 ? ' matches these filters' : ' match these filters') : ''}
              {showSpent && (
                <>
                  {' · '}Spent <span className="num">{formatRupees(sum.expenseMinor)}</span>
                </>
              )}
              {showReceived && (
                <>
                  {' · '}Received <span className="num">{formatRupees(sum.incomeMinor)}</span>
                </>
              )}
              {sum.investedNetMinor !== 0 && (
                <>
                  {' · '}
                  {sum.investedNetMinor < 0 ? COPY.takenOutOfInvesting : COPY.putIntoInvesting}{' '}
                  <span className="num">{formatRupees(Math.abs(sum.investedNetMinor))}</span>
                </>
              )}
              {filtersActive && <span className="muted"> (filtered view, not all your entries)</span>}
            </p>
          )}

          {total === 0 && !filtersActive && (
            <div className="card" style={{ marginTop: 16 }}>
              <p>Nothing recorded yet.</p>
              <p className="muted">Add what you spent or received, and it will be listed here.</p>
              <button type="button" className="cta" onClick={openEntry}>
                Add an entry
              </button>
            </div>
          )}

          {total === 0 && filtersActive && (
            <div className="card" style={{ marginTop: 16 }}>
              <p>Nothing matches these filters.</p>
              <p className="muted">Your entries are all still here. Loosen or clear the filters to see them.</p>
              <button type="button" className="cta" onClick={clearFilters}>
                Clear filters
              </button>
            </div>
          )}

          {dateSorted &&
            groups.map((g) => (
              <section key={g.rows[0].id} aria-label={dayLabel(g.date)}>
                <div className="day-head">
                  <span>{dayLabel(g.date)}</span>
                </div>
                <div className="card">{g.rows.map((t) => renderRow(t, false))}</div>
              </section>
            ))}

          {!dateSorted && items.length > 0 && (
            <div className="card" style={{ marginTop: 14 }}>
              {items.map((t) => renderRow(t, true))}
            </div>
          )}

          {items.length < total && (
            <button
              type="button"
              className="cta"
              style={{ background: 'var(--soft)', color: 'var(--ink)' }}
              disabled={loadingMore}
              onClick={() => void showMore()}
            >
              {loadingMore ? 'Loading…' : `Show more (${total - items.length} left)`}
            </button>
          )}
        </div>
      )}

      {editing && (
        <EditTransactionDialog
          txn={editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={handleSaved}
          onDeleted={handleDeleted}
          onGone={handleGone}
          onCategoriesStale={() => void refreshCategories()}
        />
      )}

      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}
