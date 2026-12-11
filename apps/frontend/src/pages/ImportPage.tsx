import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ApiError } from '../api/client';
import { getImport, type ImportView } from '../api/imports';
import { COPY } from '../import/copy';
import { MapStep } from '../import/MapStep';
import { UploadStep } from '../import/UploadStep';

const TOTAL_STEPS = 4;

/** Which step a session belongs on, from where it got to. */
function stepFor(view: ImportView | null): number {
  if (!view) return 1;
  return view.status === 'UPLOADED' ? 2 : 3;
}

export function ImportPage() {
  const { importId } = useParams();
  const navigate = useNavigate();
  const [view, setView] = useState<ImportView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [remap, setRemap] = useState(false);

  const load = useCallback(async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      setView(await getImport(id));
    } catch (err) {
      setView(null);
      setError(err instanceof ApiError && err.status === 404 ? COPY.notFound : COPY.genericError);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (importId) void load(importId);
    else setView(null);
  }, [importId, load]);

  const step = importId ? (remap ? 2 : stepFor(view)) : 1;

  return (
    <div className="page-pad imp-page">
      <div className="cat-head">
        <button
          type="button"
          className="icon-btn back-btn"
          aria-label="Back to history"
          onClick={() => navigate('/history')}
        >
          <span aria-hidden="true">←</span>
        </button>
        <span className="muted">{COPY.pageTitle}</span>
      </div>
      <p className="muted imp-step" aria-label="Progress">
        {COPY.stepLabel(step, TOTAL_STEPS)} · {COPY.stepNames[step - 1]}
      </p>

      {!importId && <UploadStep />}

      {importId && loading && (
        <p className="muted" role="status">
          {COPY.loading}
        </p>
      )}
      {importId && error && (
        <>
          <p className="form-error" role="alert">
            {error}
          </p>
          <button type="button" className="link-btn" onClick={() => navigate('/import')}>
            {COPY.backToImports}
          </button>
        </>
      )}

      {view && !loading && (view.status === 'UPLOADED' || remap) && view.rowCount === 0 && (
        <>
          <p className="imp-note" role="status">
            {COPY.headingsOnly}
          </p>
          <button type="button" className="cta" onClick={() => navigate('/import')}>
            {COPY.chooseAnother}
          </button>
        </>
      )}

      {view && !loading && (view.status === 'UPLOADED' || remap) && view.rowCount > 0 && (
        <MapStep
          view={view}
          onBack={() => navigate('/import')}
          onConfirmed={(v) => {
            setRemap(false);
            setView(v);
          }}
        />
      )}

      {view && !loading && view.status !== 'UPLOADED' && !remap && (
        <div className="card">
          <b className="num" style={{ fontSize: 18 }}>
            {COPY.mappingSavedTitle}
          </b>
          <p className="muted" style={{ marginTop: 8, lineHeight: 1.5 }}>
            {COPY.mappingSavedBody(view.rowCount)}
          </p>
          <div className="imp-actions">
            <button type="button" className="link-btn" onClick={() => setRemap(true)}>
              {COPY.back}
            </button>
            <button type="button" className="link-btn" onClick={() => navigate('/import')}>
              {COPY.backToImports}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
