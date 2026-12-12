import { useCallback, useEffect, useState } from 'react';
import { listImports, type ImportView } from '../api/imports';
import { dayLabel, todayInIST } from '../dates';
import { COPY } from './copy';
import { ReversalDialog } from './ReversalDialog';

/** Past imports with their date, file, size and range, each with undo. */
export function PastImports() {
  const [items, setItems] = useState<ImportView[] | null>(null);
  const [undoing, setUndoing] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await listImports();
      setItems(res.items.filter((i) => i.status === 'COMMITTED' || i.status === 'REVERSED'));
    } catch {
      setItems([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (items === null) return null;

  return (
    <>
      <h2 className="imp-h2">{COPY.pastTitle}</h2>
      {message && (
        <p className="imp-note" role="status">
          {message}
        </p>
      )}
      {items.length === 0 ? (
        <p className="muted">{COPY.pastNone}</p>
      ) : (
        <div className="card imp-list">
          {items.map((i) => {
            const rows = i.result?.imported ?? 0;
            return (
              <div className="imp-list-row" key={i.id}>
                <span className="imp-list-main">
                  <b>{i.fileName}</b>
                  <span className="muted">
                    {i.committedAt ? dayLabel(todayInIST(Date.parse(i.committedAt))) : ''} ·{' '}
                    {i.dateRange
                      ? COPY.pastRow(rows, dayLabel(i.dateRange.from), dayLabel(i.dateRange.to))
                      : COPY.pastRowNone(rows)}
                  </span>
                </span>
                <span className="imp-list-actions">
                  {i.status === 'REVERSED' ? (
                    <span className="tag">{COPY.pastUndone}</span>
                  ) : (
                    <button type="button" className="link-btn" onClick={() => setUndoing(i.id)}>
                      {COPY.undoButton}
                    </button>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}
      {undoing && (
        <ReversalDialog
          importId={undoing}
          onClose={() => setUndoing(null)}
          onDone={(m) => {
            setUndoing(null);
            setMessage(m);
            void load();
          }}
        />
      )}
    </>
  );
}
