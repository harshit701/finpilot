import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import type { Category } from '../api/categories';
import { listCategories } from '../api/categories';
import { commitImport, getPreview, type CommitResult, type ImportRow, type ImportSummary } from '../api/imports';
import { dayLabel } from '../dates';
import { formatRupees } from '../money';
import { COPY } from './copy';

interface Props {
  importId: string;
  onBack: () => void;
  onCommitted: (result: CommitResult) => void;
  /** The server says this import was already added: show where it got to. */
  onAlreadyAdded: () => void;
}

export function PreviewStep({ importId, onBack, onCommitted, onAlreadyAdded }: Props) {
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(
    async (p: number, append: boolean) => {
      try {
        const res = await getPreview(importId, p);
        setSummary(res.summary);
        setRows((prev) => (append ? [...prev, ...res.rows.items] : res.rows.items));
        setTotal(res.rows.total);
        setPage(p);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : COPY.genericError);
      }
    },
    [importId],
  );

  useEffect(() => {
    void load(1, false);
    listCategories()
      .then((l) => setCategories(l.items))
      .catch(() => setCategories([]));
  }, [load]);

  async function add() {
    setAdding(true);
    setError(null);
    try {
      onCommitted(await commitImport(importId));
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        onAlreadyAdded();
        return;
      }
      setError(err instanceof ApiError && err.status < 500 ? err.message : COPY.addFailed);
      setAdding(false);
    }
  }

  const s = summary;
  const catName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? null;

  return (
    <>
      <h1>{COPY.previewTitle}</h1>
      <p className="muted" style={{ margin: '6px 0 14px', lineHeight: 1.5 }}>
        {COPY.previewIntro}
      </p>

      {s && (
        <div className="card" aria-live="polite">
          <b className="h3">{COPY.previewSummaryTitle}</b>
          <ul className="imp-summary">
            <li>{COPY.sumToImport(s.toImport)}</li>
            <li>{COPY.sumSkipped(s.skippedDuplicates)}</li>
            <li>{COPY.sumExcluded(s.excluded)}</li>
            {s.needsAttention > 0 && <li>{COPY.sumAttention(s.needsAttention)}</li>}
            <li>{COPY.sumUncategorised(s.uncategorised)}</li>
            <li>
              {COPY.sumMoneyIn} {formatRupees(s.moneyInMinor)} · {COPY.sumMoneyOut} {formatRupees(s.moneyOutMinor)}
            </li>
            <li>{s.dateFrom && s.dateTo ? COPY.sumDates(dayLabel(s.dateFrom), dayLabel(s.dateTo)) : COPY.sumNoDates}</li>
          </ul>
          {s.toImport === 0 && <p className="imp-note">{COPY.previewAllSkipped}</p>}
        </div>
      )}

      <h2 className="imp-h2">{COPY.previewRowsTitle}</h2>
      {rows.length === 0 && summary && <p className="imp-note">{COPY.previewNoRows}</p>}
      {rows.length > 0 && (
        <div className="card imp-rows">
          {rows.map((r) => (
            <div className="imp-row" key={r.id}>
              <div className="imp-row-top">
                <span className="imp-list-main">
                  <b>{r.description ?? COPY.noDescription}</b>
                  <span className="muted">
                    {r.date ? dayLabel(r.date) : ''} · {r.direction === 'INCOME' ? 'In' : 'Out'}{' '}
                    {r.amountMinor !== null ? formatRupees(r.amountMinor) : ''}
                    {catName(r.categoryId) ? ` · ${catName(r.categoryId)}` : ''}
                  </span>
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
      {rows.length < total && (
        <button type="button" className="link-btn" onClick={() => void load(page + 1, true)}>
          {COPY.allRowsMore}
        </button>
      )}

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {adding && s ? (
        <div role="status" aria-live="polite" className="card">
          <b>{COPY.adding(s.toImport)}</b>
          <div className="imp-progress imp-indeterminate" aria-hidden="true">
            <span />
          </div>
          <p className="muted">{COPY.addingNote}</p>
        </div>
      ) : (
        <button type="button" className="cta" disabled={!s || s.toImport === 0} onClick={() => void add()}>
          {s && s.toImport > 0 ? COPY.addButton(s.toImport) : COPY.addNothing}
        </button>
      )}
      <div className="imp-actions">
        <button type="button" className="link-btn" disabled={adding} onClick={onBack}>
          {COPY.backToReview}
        </button>
      </div>
    </>
  );
}
