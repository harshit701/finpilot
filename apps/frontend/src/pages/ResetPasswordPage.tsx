import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { confirmPasswordReset } from '../api/auth';
import { ApiError } from '../api/client';
import { AuthLayout } from '../components/AuthLayout';
import { MIN_PASSWORD_LENGTH, passwordProblem } from '../auth/passwordRules';
const linkButton = { display: 'grid', placeItems: 'center', textDecoration: 'none' } as const;

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [linkProblem, setLinkProblem] = useState(!token);
  const [done, setDone] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const problem = passwordProblem(password);
    if (problem) {
      setError(problem);
      return;
    }
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await confirmPasswordReset(token, password);
      setDone(true);
    } catch (err) {
      // An expired, used or malformed link all end the same way: a fresh link.
      if (err instanceof ApiError && err.status === 400 && /link/i.test(err.message)) {
        setLinkProblem(true);
      } else {
        setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <AuthLayout>
        <h1>Password changed</h1>
        <p className="muted" style={{ lineHeight: 1.55 }}>
          You have been logged out everywhere. Log in with your new password.
        </p>
        <Link to="/login" className="cta" style={linkButton}>
          Log in
        </Link>
      </AuthLayout>
    );
  }

  if (linkProblem) {
    return (
      <AuthLayout>
        <h1>This link no longer works</h1>
        <p className="muted" style={{ lineHeight: 1.55 }}>
          It may have expired or already been used. You can ask for a new one.
        </p>
        <Link to="/forgot" className="cta" style={linkButton}>
          Send a new link
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <h1>Choose a new password</h1>
      <form onSubmit={handleSubmit} className="field">
        <label htmlFor="password">New password</label>
        <input
          id="password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        <p className="hint">
          At least {MIN_PASSWORD_LENGTH} characters, with an uppercase letter, a lowercase letter, a digit and a
          special character.
        </p>
        <label htmlFor="confirm">Type it again</label>
        <input
          id="confirm"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          required
        />
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="cta" disabled={submitting}>
          {submitting ? 'Saving…' : 'Set password'}
        </button>
        <p className="hint">You will be logged out of your other devices.</p>
      </form>
    </AuthLayout>
  );
}
