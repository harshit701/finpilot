import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { AuthLayout } from '../components/AuthLayout';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      navigate('/', { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setLocked(true);
      } else {
        setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (locked) {
    return (
      <AuthLayout>
        <h1>Too many attempts</h1>
        <p className="muted" style={{ lineHeight: 1.55 }}>
          For your safety, logging in is paused for a short while. Please wait a minute and try again.
        </p>
        <Link to="/forgot" className="cta" style={{ display: 'grid', placeItems: 'center', textDecoration: 'none' }}>
          Reset your password
        </Link>
        <p style={{ textAlign: 'center', marginTop: 8 }}>
          <button type="button" className="link-btn" onClick={() => setLocked(false)}>
            Back to log in
          </button>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout tabs>
      <form onSubmit={handleSubmit} className="field">
        <label htmlFor="email">Email</label>
        <input
          id="email"
          type="email"
          autoComplete="email"
          placeholder="name@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />

        <label htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          placeholder="Your password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />

        <p style={{ textAlign: 'right', marginTop: 6 }}>
          <Link to="/forgot">Forgot password?</Link>
        </p>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <button type="submit" className="cta" disabled={submitting}>
          {submitting ? 'Logging in…' : 'Log in'}
        </button>
      </form>
    </AuthLayout>
  );
}
