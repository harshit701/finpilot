import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../api/client';
import {
  UploadCancelled,
  discardImport,
  getImportLimits,
  listImports,
  uploadImport,
  type ImportLimits,
  type ImportView,
} from '../api/imports';
import { COPY } from './copy';
import { percent } from './format';

const ACCEPT = '.csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

interface Props {
  /** Shown beneath the upload box (past imports arrive in a later step). */
  extra?: React.ReactNode;
  onChanged?: () => void;
}

export function UploadStep({ extra }: Props) {
  const navigate = useNavigate();
  const [limits, setLimits] = useState<ImportLimits | null>(null);
  const [unfinished, setUnfinished] = useState<ImportView[]>([]);
  const [uploading, setUploading] = useState<{ name: string; progress: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState<ImportView | null>(null);
  const controller = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const [l, list] = await Promise.all([getImportLimits(), listImports()]);
      setLimits(l);
      setUnfinished(list.items.filter((i) => ['UPLOADED', 'MAPPED', 'PREVIEWED'].includes(i.status)));
    } catch {
      setMessage(COPY.genericError);
    }
  }, []);

  useEffect(() => {
    void load();
    return () => controller.current?.abort();
  }, [load]);

  async function start(file: File | undefined) {
    if (!file) return;
    if (uploading) {
      setMessage(COPY.oneFileAtATime);
      return;
    }
    setMessage(null);
    if (limits && file.size > limits.maxFileBytes) {
      setMessage(COPY.tooBig(limits.maxFileLabel));
      return;
    }
    const ctl = new AbortController();
    controller.current = ctl;
    setUploading({ name: file.name, progress: 0 });
    try {
      const view = await uploadImport(file, {
        signal: ctl.signal,
        onProgress: (f) => setUploading({ name: file.name, progress: f }),
      });
      navigate(`/import/${view.id}`);
    } catch (err) {
      if (err instanceof UploadCancelled) setMessage(COPY.uploadCancelled);
      else setMessage(err instanceof ApiError ? err.message : COPY.uploadFailed);
      setUploading(null);
    } finally {
      controller.current = null;
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    void start(e.dataTransfer.files[0]);
  }

  async function discard(view: ImportView) {
    try {
      await discardImport(view.id);
      setConfirmDiscard(null);
      await load();
    } catch {
      setMessage(COPY.genericError);
      setConfirmDiscard(null);
    }
  }

  return (
    <>
      <h1>{COPY.chooseTitle}</h1>
      <p className="muted" style={{ margin: '6px 0 14px', lineHeight: 1.5 }}>
        {COPY.chooseIntro(limits?.maxFileLabel ?? '5 MB')}
      </p>

      <div
        className={`card imp-drop${dragging ? ' is-over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        {uploading ? (
          <div role="status" aria-live="polite">
            <b>{COPY.uploading(uploading.name)}</b>
            <div
              className="imp-progress"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent(uploading.progress)}
            >
              <span style={{ width: `${percent(uploading.progress)}%` }} />
            </div>
            <p className="muted">{COPY.uploadPercent(percent(uploading.progress))}</p>
            <button type="button" className="link-btn" onClick={() => controller.current?.abort()}>
              {COPY.cancelUpload}
            </button>
          </div>
        ) : (
          <>
            <div className="imp-drop-icon" aria-hidden="true">
              ↑
            </div>
            <b>{COPY.dropTitle}</b>
            <p className="muted">{COPY.dropHint}</p>
            <input
              ref={inputRef}
              id="import-file"
              type="file"
              accept={ACCEPT}
              className="sr-only"
              onChange={(e) => void start(e.target.files?.[0])}
            />
            <label htmlFor="import-file" className="cta imp-choose">
              {COPY.chooseButton}
            </label>
          </>
        )}
      </div>

      {message && (
        <p className="form-error" role="alert">
          {message}
        </p>
      )}

      {unfinished.length > 0 && (
        <>
          <h2 className="imp-h2">{COPY.unfinishedTitle}</h2>
          <p className="muted" style={{ marginBottom: 8 }}>
            {COPY.unfinishedNote}
          </p>
          <div className="card imp-list">
            {unfinished.map((i) => (
              <div className="imp-list-row" key={i.id}>
                <span className="imp-list-main">
                  <b>{i.fileName}</b>
                  <span className="muted">{COPY.unfinishedRow(i.rowCount)}</span>
                </span>
                <span className="imp-list-actions">
                  <button type="button" className="link-btn" onClick={() => navigate(`/import/${i.id}`)}>
                    {COPY.continueImport}
                  </button>
                  <button type="button" className="link-btn" onClick={() => setConfirmDiscard(i)}>
                    {COPY.discardImport}
                  </button>
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      {extra}

      {confirmDiscard && (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setConfirmDiscard(null)}>
          <div
            className="modal card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="discard-title"
            onKeyDown={(e) => e.key === 'Escape' && setConfirmDiscard(null)}
          >
            <b className="num" id="discard-title" style={{ fontSize: 18 }}>
              {COPY.discardTitle}
            </b>
            <p className="muted" style={{ marginTop: 8, lineHeight: 1.5 }}>
              {COPY.discardBody}
            </p>
            <div className="modal-actions">
              <button type="button" className="link-btn" autoFocus onClick={() => setConfirmDiscard(null)}>
                {COPY.discardKeep}
              </button>
              <button type="button" className="link-btn" onClick={() => void discard(confirmDiscard)}>
                {COPY.discardConfirm}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
