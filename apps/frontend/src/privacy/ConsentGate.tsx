import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { acceptConsent, getConsent, type ConsentStatus } from '../api/privacy';
import { useAuth } from '../auth/AuthContext';
import { COPY } from './copy';

/**
 * Asks for agreement to the current privacy wording before the app opens, and
 * again whenever the wording changes. The data screens stay reachable without
 * agreeing, so someone who would rather leave can still download or delete.
 */
export function ConsentGate({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [status, setStatus] = useState<ConsentStatus | null>(null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const userId = user?.id;

  useEffect(() => {
    let cancelled = false;
    setChecked(false);
    getConsent()
      .then((s) => !cancelled && setStatus(s))
      // The record is not a security check; if it cannot be read, the app still opens.
      .catch(() => !cancelled && setStatus(null))
      .finally(() => !cancelled && setChecked(true));
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const onDataScreen = location.pathname.startsWith('/settings/privacy');
  if (onDataScreen) return <>{children}</>;
  if (!checked) return <p className="page-status">Loading…</p>;
  if (!status || !status.needsConsent) return <>{children}</>;

  async function agree() {
    if (!status) return;
    setBusy(true);
    setError(null);
    try {
      setStatus(await acceptConsent(status.current.version));
    } catch {
      setError(COPY.acceptFailed);
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="page-pad consent-gate">
      <h1>{status.current.title}</h1>
      <p className="muted" style={{ marginTop: 4 }}>
        {COPY.gateIntro}
      </p>
      <div className="card" style={{ marginTop: 16 }}>
        {status.current.paragraphs.map((p) => (
          <p key={p} className="consent-text">
            {p}
          </p>
        ))}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="button" className="cta" disabled={busy} onClick={() => void agree()}>
          {busy ? COPY.accepting : status.current.acceptLabel}
        </button>
      </div>
      <p className="muted consent-also">
        {COPY.gateAlso} <Link to="/settings/privacy">{COPY.settingsTitle}</Link>
        {' · '}
        <button type="button" className="link-btn" onClick={() => void leave()}>
          Log out
        </button>
      </p>
    </div>
  );
}
