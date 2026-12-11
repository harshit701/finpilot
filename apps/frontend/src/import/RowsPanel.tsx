import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ApiError } from '../api/client';
import type { Category } from '../api/categories';
import {
  bulkDuplicates,
  listRows,
  patchRow,
  type ImportRow,
  type RowCounts,
  type RowPatch,
  type RowsView,
} from '../api/imports';
import { dayLabel } from '../dates';
import { formatRupees, paiseToRupees } from '../money';
import { COPY } from './copy';

interface Props {
  importId: string;
  view: RowsView;
  categories: Category[];
  onCounts: (counts: RowCounts) => void;
  onMessage: (message: string) => void;
}

const today = () => new Date().toISOString().slice(0, 10);

function amountText(row: ImportRow) {
  if (row.amountMinor === null) return '—';
  return `${row.direction === 'INCOME' ? 'In' : 'Out'} ${formatRupees(row.amountMinor)}`;
}

function statusTag(row: ImportRow) {
  switch (row.status) {
    case 'READY':
      return COPY.rowReady;
    case 'NEEDS_ATTENTION':
      return COPY.rowAttention;
    case 'UNUSABLE':
      return COPY.rowUnusable;
    case 'EXCLUDED':
      return row.autoExcluded ? COPY.rowLeftOutAuto : COPY.rowLeftOut;
    case 'SUSPECTED_DUPLICATE':
      return COPY.rowDuplicate;
    case 'CONFIRMED_NOT_DUPLICATE':
      return COPY.rowNotDuplicate;
  }
}

function RowEditor({
  row,
  onSave,
  onCancel,
  busy,
  error,
}: {
  row: ImportRow;
  onSave: (patch: RowPatch) => void;
  onCancel: () => void;
  busy: boolean;
  error: string | null;
}) {
  const [date, setDate] = useState(row.date ?? '');
  const [amount, setAmount] = useState(row.amountMinor === null ? '' : paiseToRupees(row.amountMinor));
  const [direction, setDirection] = useState(row.direction ?? 'EXPENSE');
  const [description, setDescription] = useState(row.description ?? '');
  const id = `edit-${row.id}`;

  function submit(e: FormEvent) {
    e.preventDefault();
    const patch: RowPatch = {};
    if (date && date !== row.date) patch.date = date;
    if (amount.trim() !== '' && amount !== (row.amountMinor === null ? '' : paiseToRupees(row.amountMinor))) {
      patch.amount = amount;
    }
    if (direction !== row.direction) patch.direction = direction;
    if (description !== (row.description ?? '')) patch.description = description;
    onSave(patch);
  }

  return (
    <form className="imp-edit" onSubmit={submit}>
      <div className="imp-edit-grid">
        <div className="imp-field">
          <label htmlFor={`${id}-date`}>{COPY.editDate}</label>
          <input
            id={`${id}-date`}
            className="imp-select"
            type="date"
            value={date}
            max={today()}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <div className="imp-field">
          <label htmlFor={`${id}-amount`}>{COPY.editAmount}</label>
          <input
            id={`${id}-amount`}
            className="imp-select"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
        <div className="imp-field">
          <label htmlFor={`${id}-dir`}>{COPY.editDirection}</label>
          <select
            id={`${id}-dir`}
            className="imp-select"
            value={direction}
            onChange={(e) => setDirection(e.target.value as 'EXPENSE' | 'INCOME')}
          >
            <option value="EXPENSE">{COPY.editMoneyOut}</option>
            <option value="INCOME">{COPY.editMoneyIn}</option>
          </select>
        </div>
        <div className="imp-field imp-wide">
          <label htmlFor={`${id}-desc`}>{COPY.editDescription}</label>
          <input
            id={`${id}-desc`}
            className="imp-select"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="imp-actions">
        <button type="submit" className="imp-btn" disabled={busy}>
          {COPY.editSave}
        </button>
        <button type="button" className="link-btn" onClick={onCancel}>
          {COPY.editCancel}
        </button>
      </div>
    </form>
  );
}

export function RowsPanel({ importId, view, categories, onCounts, onMessage }: Props) {
  const [items, setItems] = useState<ImportRow[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [pattern, setPattern] = useState<{ reason: string; count: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState({ from: '', to: '' });
  const catName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? null;

  const load = useCallback(
    async (p: number, append: boolean) => {
      setLoading(true);
      try {
        const res = await listRows(importId, view, p);
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setPage(p);
        setTotal(res.total);
        setPattern(res.pattern);
        onCounts(res.counts);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : COPY.genericError);
      } finally {
        setLoading(false);
      }
    },
    [importId, view, onCounts],
  );

  useEffect(() => {
    void load(1, false);
  }, [load]);

  async function act(row: ImportRow, patch: RowPatch, done?: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await patchRow(importId, row.id, patch);
      onCounts(res.counts);
      setEditing(null);
      await load(1, false);
      if (done) onMessage(done);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : COPY.genericError);
    } finally {
      setBusy(false);
    }
  }

  async function bulk(action: 'skip_all' | 'add_all') {
    setBusy(true);
    setError(null);
    try {
      const res = await bulkDuplicates(importId, action, {
        from: range.from || undefined,
        to: range.to || undefined,
      });
      onCounts(res.counts);
      await load(1, false);
      onMessage(COPY.dupBulkDone(res.changed));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : COPY.genericError);
    } finally {
      setBusy(false);
    }
  }

  const empty =
    !loading && items.length === 0
      ? view === 'attention'
        ? COPY.nothingToLookAt
        : view === 'duplicates'
          ? COPY.noDuplicates
          : null
      : null;

  return (
    <div>
      {pattern && view === 'attention' && (
        <div className="imp-note" role="status">
          <b>{COPY.patternTitle}</b>
          <span className="imp-block">{COPY.patternBody(pattern.reason, pattern.count)}</span>
        </div>
      )}

      {view === 'duplicates' && items.length > 0 && (
        <div className="card">
          <b>{COPY.dupBulkTitle}</b>
          <div className="imp-range">
            <label htmlFor="dup-from" className="muted">
              {COPY.dupRangeLabel}
            </label>
            <input
              id="dup-from"
              type="date"
              className="imp-select"
              value={range.from}
              onChange={(e) => setRange({ ...range, from: e.target.value })}
            />
            <span className="muted">{COPY.dupRangeAnd}</span>
            <input
              id="dup-to"
              aria-label={COPY.dupRangeAnd}
              type="date"
              className="imp-select"
              value={range.to}
              onChange={(e) => setRange({ ...range, to: e.target.value })}
            />
          </div>
          <div className="imp-actions">
            <button type="button" className="imp-btn" disabled={busy} onClick={() => void bulk('skip_all')}>
              {COPY.dupSkipAll}
            </button>
            <button type="button" className="imp-btn" disabled={busy} onClick={() => void bulk('add_all')}>
              {COPY.dupAddAll}
            </button>
          </div>
        </div>
      )}

      {error && editing === null && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {loading && items.length === 0 && (
        <p className="muted" role="status">
          {COPY.loading}
        </p>
      )}
      {empty && <p className="imp-note">{empty}</p>}

      {items.length > 0 && (
        <div className="card imp-rows">
          {items.map((row) => {
            const open = editing === row.id;
            const fixable = row.status === 'NEEDS_ATTENTION' || row.status === 'UNUSABLE';
            const dup = row.duplicate;
            return (
              <div className="imp-row" key={row.id}>
                <div className="imp-row-top">
                  <span className="imp-list-main">
                    <b>{row.description ?? COPY.noDescription}</b>
                    <span className="muted">
                      {row.date ? dayLabel(row.date) : COPY.noDate} · {amountText(row)}
                      {catName(row.categoryId) ? ` · ${catName(row.categoryId)}` : ''}
                    </span>
                  </span>
                  <span className="tag">{statusTag(row)}</span>
                </div>

                {row.problem && (row.status === 'NEEDS_ATTENTION' || row.status === 'UNUSABLE' || row.status === 'EXCLUDED') && (
                  <p className="muted imp-reason">{row.problem}</p>
                )}

                {dup && (
                  <div className="imp-compare">
                    <div>
                      <span className="muted">{COPY.dupYourFile}</span>
                      <b>{row.description ?? COPY.noDescription}</b>
                      <span>
                        {row.date ? dayLabel(row.date) : ''} · {amountText(row)}
                      </span>
                    </div>
                    <div>
                      <span className="muted">
                        {dup.existing ? COPY.dupYourEntry : COPY.dupAlsoInFile(dup.matchedRow?.position ?? 0)}
                      </span>
                      <b>{(dup.existing ? dup.existing.description : dup.matchedRow?.description) ?? COPY.noDescription}</b>
                      {dup.existing && (
                        <span>
                          {dayLabel(dup.existing.date)} · {dup.existing.direction === 'INCOME' ? 'In' : 'Out'}{' '}
                          {formatRupees(dup.existing.amountMinor)}
                          {catName(dup.existing.categoryId) ? ` · ${catName(dup.existing.categoryId)}` : ''}
                        </span>
                      )}
                    </div>
                    <p className="muted imp-reason">{dup.confidence === 'likely' ? COPY.dupLikely : COPY.dupPossible}</p>
                  </div>
                )}

                <div className="imp-actions">
                  {row.status === 'SUSPECTED_DUPLICATE' && (
                    <button type="button" className="link-btn" disabled={busy} onClick={() => void act(row, { notDuplicate: true })}>
                      {COPY.dupAddAnyway}
                    </button>
                  )}
                  {row.status === 'CONFIRMED_NOT_DUPLICATE' && (
                    <button type="button" className="link-btn" disabled={busy} onClick={() => void act(row, { notDuplicate: false })}>
                      {COPY.dupSkip}
                    </button>
                  )}
                  {fixable && !open && (
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => {
                        setError(null);
                        setEditing(row.id);
                      }}
                    >
                      {COPY.rowFix}
                    </button>
                  )}
                  {row.status === 'EXCLUDED' ? (
                    <button type="button" className="link-btn" disabled={busy} onClick={() => void act(row, { excluded: false })}>
                      {COPY.rowBringBack}
                    </button>
                  ) : (
                    <button type="button" className="link-btn" disabled={busy} onClick={() => void act(row, { excluded: true })}>
                      {COPY.rowLeaveOut}
                    </button>
                  )}
                </div>

                {open && (
                  <RowEditor
                    row={row}
                    busy={busy}
                    error={error}
                    onCancel={() => setEditing(null)}
                    onSave={(patch) => void act(row, patch, COPY.editSaved)}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      {items.length < total && (
        <button type="button" className="link-btn" disabled={loading} onClick={() => void load(page + 1, true)}>
          {COPY.allRowsMore}
        </button>
      )}
    </div>
  );
}
