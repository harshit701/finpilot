import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { CommitResult, ImportView } from '../api/imports';
import { formatRupees } from '../money';
import { dayLabel } from '../dates';
import { COPY } from './copy';
import { ReversalDialog } from './ReversalDialog';

interface Props {
  view: ImportView;
  result: CommitResult | null;
  onChanged: () => void;
}

/** What happened, in the same terms as the preview, with undo kept close. */
export function ResultStep({ view, result, onChanged }: Props) {
  const navigate = useNavigate();
  const [undoing, setUndoing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const r = result ?? view.result;
  const reversed = view.status === 'REVERSED';

  if (!r) return null;

  return (
    <>
      <p className="muted">{COPY.pageTitle}</p>
      {reversed ? (
        <>
          <h1 style={{ marginTop: 6 }}>{COPY.reversedTitle}</h1>
          <p className="muted" style={{ margin: '6px 0 14px', lineHeight: 1.5 }}>
            {COPY.reversedBody(r.imported)}
          </p>
        </>
      ) : r.imported > 0 ? (
        <>
          <h1 style={{ marginTop: 6 }}>{COPY.resultTitleDone(r.imported)}</h1>
          <p className="muted" style={{ margin: '6px 0 14px', lineHeight: 1.5 }}>
            {COPY.resultBody(r.skippedDuplicates, r.excluded, r.uncategorised)}
            {r.needsAttention > 0 ? ` ${COPY.resultMore(r.needsAttention)}` : ''}
          </p>
        </>
      ) : (
        <>
          <h1 style={{ marginTop: 6 }}>{COPY.resultTitleNone}</h1>
          <p className="muted" style={{ margin: '6px 0 14px', lineHeight: 1.5 }}>
            {COPY.resultNoneBody}
          </p>
        </>
      )}

      <div className="card">
        <ul className="imp-summary">
          <li>{reversed ? COPY.sumRemoved(r.imported) : COPY.sumAdded(r.imported)}</li>
          <li>{COPY.sumSkipped(r.skippedDuplicates)}</li>
          <li>{COPY.sumExcluded(r.excluded)}</li>
          <li>{COPY.sumUncategorised(r.uncategorised)}</li>
          <li>
            {COPY.sumMoneyIn} {formatRupees(r.moneyInMinor)} · {COPY.sumMoneyOut} {formatRupees(r.moneyOutMinor)}
          </li>
          <li>{r.dateFrom && r.dateTo ? COPY.sumDates(dayLabel(r.dateFrom), dayLabel(r.dateTo)) : COPY.sumNoDates}</li>
        </ul>
      </div>

      {message && (
        <p className="imp-note" role="status">
          {message}
        </p>
      )}

      {!reversed && r.imported > 0 && (
        <div className="card">
          <b className="h3">{COPY.undoCardTitle}</b>
          <p className="muted" style={{ margin: '4px 0 10px', lineHeight: 1.5 }}>
            {COPY.undoCardBody}
          </p>
          <button type="button" className="imp-btn" onClick={() => setUndoing(true)}>
            {COPY.undoButton}
          </button>
        </div>
      )}

      <button type="button" className="cta" onClick={() => navigate('/history')}>
        {COPY.seeHistory}
      </button>
      <div className="imp-actions">
        <button type="button" className="link-btn" onClick={() => navigate('/import')}>
          {COPY.importAnother}
        </button>
      </div>

      {undoing && (
        <ReversalDialog
          importId={view.id}
          onClose={() => setUndoing(false)}
          onDone={(m) => {
            setUndoing(false);
            setMessage(m);
            onChanged();
          }}
        />
      )}
    </>
  );
}
