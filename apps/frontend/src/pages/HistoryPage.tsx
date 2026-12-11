import { useCallback, useEffect, useMemo, useState } from 'react';
import { listCategories } from '../api/categories';
import { listTransactions, type Transaction } from '../api/transactions';
import { dayLabel } from '../dates';
import { useEntry } from '../entry/EntryContext';
import { formatRupees } from '../money';

const PAGE_SIZE = 30;

export function HistoryPage() {
  const { openEntry, entryVersion } = useEntry();
  const [items, setItems] = useState<Transaction[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadingMore, setLoadingMore] = useState(false);

  // Page 1 is refetched whenever an entry is saved, so a new row appears
  // without a reload. Later pages are appended by "Show more".
  useEffect(() => {
    let cancelled = false;
    Promise.all([listTransactions(1, PAGE_SIZE), listCategories()])
      .then(([txns, cats]) => {
        if (cancelled) return;
        setItems(txns.items);
        setTotal(txns.total);
        setPage(1);
        setNames(new Map(cats.items.map((c) => [c.id, c.name])));
        setStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [entryVersion]);

  const showMore = useCallback(async () => {
    setLoadingMore(true);
    try {
      const next = await listTransactions(page + 1, PAGE_SIZE);
      setItems((current) => {
        const seen = new Set(current.map((t) => t.id));
        return [...current, ...next.items.filter((t) => !seen.has(t.id))];
      });
      setTotal(next.total);
      setPage(page + 1);
    } finally {
      setLoadingMore(false);
    }
  }, [page]);

  const groups = useMemo(() => {
    const out: { date: string; rows: Transaction[] }[] = [];
    for (const t of items) {
      const last = out[out.length - 1];
      if (last && last.date === t.date) last.rows.push(t);
      else out.push({ date: t.date, rows: [t] });
    }
    return out;
  }, [items]);

  return (
    <div className="page-pad">
      <h1>History</h1>

      {status === 'loading' && <p className="page-status">Loading your entries…</p>}

      {status === 'error' && (
        <div className="card" style={{ marginTop: 16 }}>
          <p>Your entries could not load. Check your connection and try again.</p>
        </div>
      )}

      {status === 'ready' && total === 0 && (
        <div className="card" style={{ marginTop: 16 }}>
          <p>Nothing recorded yet.</p>
          <p className="muted">Add what you spent or received, and it will be listed here.</p>
          <button type="button" className="cta" onClick={openEntry}>
            Add an entry
          </button>
        </div>
      )}

      {status === 'ready' &&
        groups.map((g) => (
          <section key={g.date} aria-label={dayLabel(g.date)}>
            <div className="day-head">
              <span>{dayLabel(g.date)}</span>
            </div>
            <div className="card">
              {g.rows.map((t) => (
                <div key={t.id} className="txn-row">
                  <div className="txn-main">
                    <div className="txn-title">
                      {t.categoryId ? (names.get(t.categoryId) ?? 'Uncategorised') : 'Uncategorised'}
                    </div>
                    {t.note && <div className="txn-sub">{t.note}</div>}
                  </div>
                  <div className={`txn-amount num ${t.direction === 'INCOME' ? 'income' : ''}`}>
                    <span className="sr-only">{t.direction === 'INCOME' ? 'Received ' : 'Spent '}</span>
                    {t.direction === 'INCOME' ? '+' : '−'}
                    {formatRupees(t.amountMinor)}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}

      {status === 'ready' && items.length < total && (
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
  );
}
