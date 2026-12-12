import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '../api/client';
import { deleteAccount, downloadExport, getConsent, type ConsentStatus } from '../api/privacy';
import { clearSession } from '../auth/session';
import { useAuth } from '../auth/AuthContext';
import { COPY } from '../privacy/copy';

function formatAgreed(iso: string) {
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function PrivacyPage() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [consent, setConsent] = useState<ConsentStatus | null>(null);
  const [showText, setShowText] = useState(false);
  const [exporting, setExporting] = useState<'json' | 'csv' | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    getConsent()
      .then(setConsent)
      .catch(() => setConsent(null));
  }, []);

  async function runExport(format: 'json' | 'csv') {
    setExporting(format);
    setExportError(null);
    try {
      await downloadExport(format);
    } catch (err) {
      setExportError(err instanceof ApiError && err.status === 429 ? COPY.exportTooMany : COPY.exportFailed);
    } finally {
      setExporting(null);
    }
  }

  async function runDelete() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteAccount(typed);
      // The account and its sessions are gone, so there is nothing to log out of.
      clearSession();
      await logout();
      navigate('/login', { replace: true });
    } catch (err) {
      setDeleteError(err instanceof ApiError && err.status === 429 ? COPY.deleteTooMany : COPY.deleteFailed);
      setDeleting(false);
    }
  }

  return (
    <div className="page-pad">
      <p>
        <Link to="/settings">← {COPY.back}</Link>
      </p>
      <h1>{COPY.pageTitle}</h1>

      <div className="card" style={{ marginTop: 16 }}>
        <b className="num" style={{ fontSize: 18 }}>
          {COPY.agreementHeading}
        </b>
        {consent && (
          <p className="muted" style={{ marginTop: 6, lineHeight: 1.5 }}>
            {consent.accepted ? COPY.agreedOn(formatAgreed(consent.accepted.acceptedAt)) : COPY.notAgreed}
          </p>
        )}
        {consent && (
          <>
            <button type="button" className="link-btn" onClick={() => setShowText((s) => !s)} aria-expanded={showText}>
              {COPY.readAgain}
            </button>
            {showText &&
              consent.current.paragraphs.map((p) => (
                <p key={p} className="consent-text">
                  {p}
                </p>
              ))}
          </>
        )}
      </div>

      <div className="card">
        <b className="num" style={{ fontSize: 18 }}>
          {COPY.exportHeading}
        </b>
        <p className="muted" style={{ marginTop: 6, lineHeight: 1.5 }}>
          {COPY.exportBlurb}
        </p>
        <div className="basics-actions">
          <button type="button" className="chip" disabled={exporting !== null} onClick={() => void runExport('json')}>
            {exporting === 'json' ? COPY.exporting : COPY.exportJson}
          </button>
          <button type="button" className="chip" disabled={exporting !== null} onClick={() => void runExport('csv')}>
            {exporting === 'csv' ? COPY.exporting : COPY.exportCsv}
          </button>
        </div>
        {exportError && (
          <p className="form-error" role="alert">
            {exportError}
          </p>
        )}
      </div>

      <div className="card field">
        <b className="num" style={{ fontSize: 18 }}>
          {COPY.deleteHeading}
        </b>
        <p className="muted" style={{ marginTop: 6, lineHeight: 1.5 }}>
          {COPY.deleteBlurb}
        </p>
        <label htmlFor="delete-confirm">{COPY.deleteLabel}</label>
        <input
          id="delete-confirm"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
        {deleteError && (
          <p className="form-error" role="alert">
            {deleteError}
          </p>
        )}
        <button
          type="button"
          className="cta cta-danger"
          disabled={typed !== 'DELETE' || deleting}
          onClick={() => void runDelete()}
        >
          {deleting ? COPY.deleting : COPY.deleteButton}
        </button>
      </div>
    </div>
  );
}
