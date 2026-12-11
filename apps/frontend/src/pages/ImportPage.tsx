import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ApiError } from '../api/client';
import { getImport, type CommitResult, type ImportView } from '../api/imports';
import { COPY } from '../import/copy';
import { MapStep } from '../import/MapStep';
import { PastImports } from '../import/PastImports';
import { PreviewStep } from '../import/PreviewStep';
import { ResultStep } from '../import/ResultStep';
import { ReviewStep } from '../import/ReviewStep';
import { UploadStep } from '../import/UploadStep';

const TOTAL_STEPS = 4;

type Stage = 'map' | 'review' | 'preview' | 'result';

/** Which stage a session belongs on, from where it got to. */
function stageFor(view: ImportView): Stage {
  if (view.status === 'UPLOADED') return 'map';
  if (view.status === 'COMMITTED' || view.status === 'REVERSED') return 'result';
  return 'review';
}

const STEP_OF: Record<Stage, number> = { map: 2, review: 3, preview: 4, result: 4 };

export function ImportPage() {
  const { importId } = useParams();
  const navigate = useNavigate();
  const [view, setView] = useState<ImportView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Where the person has navigated within a session; null follows its status.
  const [override, setOverride] = useState<Stage | null>(null);
  const [result, setResult] = useState<CommitResult | null>(null);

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
    setOverride(null);
    setResult(null);
    if (importId) void load(importId);
    else setView(null);
  }, [importId, load]);

  const stage: Stage | null = view ? (override ?? stageFor(view)) : null;
  const step = importId && stage ? STEP_OF[stage] : 1;
  const ready = view && !loading;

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

      {!importId && <UploadStep extra={<PastImports />} />}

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

      {ready && stage === 'map' && view.rowCount === 0 && (
        <>
          <p className="imp-note" role="status">
            {COPY.headingsOnly}
          </p>
          <button type="button" className="cta" onClick={() => navigate('/import')}>
            {COPY.chooseAnother}
          </button>
        </>
      )}

      {ready && stage === 'map' && view.rowCount > 0 && (
        <MapStep
          view={view}
          onBack={() => navigate('/import')}
          onConfirmed={(v) => {
            setOverride('review');
            setView(v);
          }}
        />
      )}

      {ready && stage === 'review' && (
        <ReviewStep
          view={view}
          onBack={() => setOverride('map')}
          footer={(counts) => (
            <button type="button" className="cta" disabled={!counts} onClick={() => setOverride('preview')}>
              {COPY.continueToPreview}
            </button>
          )}
        />
      )}

      {ready && stage === 'preview' && (
        <PreviewStep
          importId={view.id}
          onBack={() => setOverride('review')}
          onCommitted={(r) => {
            setResult(r);
            setOverride('result');
            void load(view.id).then(() => setOverride('result'));
          }}
          onAlreadyAdded={() => {
            setOverride(null);
            void load(view.id);
          }}
        />
      )}

      {ready && stage === 'result' && (
        <ResultStep view={view} result={result} onChanged={() => void load(view.id)} />
      )}
    </div>
  );
}
