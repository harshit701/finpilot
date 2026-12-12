import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { verifyEmail } from '../api/auth';
import { AuthLayout } from '../components/AuthLayout';

type State = 'working' | 'ok' | 'problem';
const linkButton = { display: 'grid', placeItems: 'center', textDecoration: 'none' } as const;

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token');
  const [state, setState] = useState<State>(token ? 'working' : 'problem');
  // StrictMode runs effects twice in dev; the token is single-use.
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    verifyEmail(token)
      .then(() => setState('ok'))
      .catch(() => setState('problem'));
  }, [token]);

  return (
    <AuthLayout>
      {state === 'working' && <p className="muted">Confirming your email…</p>}
      {state === 'ok' && (
        <>
          <h1>Email confirmed</h1>
          <p className="muted">Thanks. Your address is confirmed.</p>
          <Link to="/" className="cta" style={linkButton}>
            Continue
          </Link>
        </>
      )}
      {state === 'problem' && (
        <>
          <h1>This link no longer works</h1>
          <p className="muted" style={{ lineHeight: 1.55 }}>
            It may have expired or already been used. Log in and choose “Send it again” in Settings to get a new one.
          </p>
          <Link to="/settings" className="cta" style={linkButton}>
            Go to Settings
          </Link>
        </>
      )}
    </AuthLayout>
  );
}
