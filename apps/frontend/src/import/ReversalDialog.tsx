import { useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { getReversal, reverseImport, type ReversalPreview } from '../api/imports';
import { COPY } from './copy';

interface Props {
  importId: string;
  onClose: () => void;
  onDone: (message: string) => void;
}

/**
 * Says how many entries undoing an import will remove, and which of them the
 * person has edited since, before anything is removed.
 */
export function ReversalDialog({ importId, onClose, onDone }: Props) {
  const [info, setInfo] = useState<ReversalPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getReversal(importId)
      .then(setInfo)
      .catch((err: unknown) => setError(err instanceof ApiError ? err.message : COPY.genericError));
  }, [importId]);

  async function confirm() {
    if (!info) return;
    setBusy(true);
    setError(null);
    try {
      const res = await reverseImport(importId, info.editedCount > 0);
      onDone(res.alreadyReversed ? COPY.undoAlready : COPY.undoDone(res.removed));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : COPY.genericError);
      setBusy(false);
    }
  }

  const nothing = info !== null && (info.alreadyReversed || info.willRemove === 0);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="modal card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="undo-title"
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
      >
        <b className="num" id="undo-title" style={{ fontSize: 18 }}>
          {COPY.undoDialogTitle}
        </b>
        {!info && !error && (
          <p className="muted" role="status" style={{ marginTop: 8 }}>
            {COPY.loading}
          </p>
        )}
        {info && (
          <div style={{ marginTop: 8, lineHeight: 1.5 }}>
            {nothing ? (
              <p className="muted">{info.alreadyReversed ? COPY.undoAlready : COPY.undoDialogNothing}</p>
            ) : (
              <>
                <p className="muted">{COPY.undoDialogBody(info.willRemove)}</p>
                {info.editedCount > 0 && <p className="muted">{COPY.undoDialogEdited(info.editedCount)}</p>}
              </>
            )}
          </div>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="link-btn" autoFocus onClick={onClose}>
            {COPY.undoKeep}
          </button>
          {info && !nothing && (
            <button type="button" className="link-btn" disabled={busy} onClick={() => void confirm()}>
              {info.editedCount > 0 ? COPY.undoConfirmEdited : COPY.undoConfirm}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
