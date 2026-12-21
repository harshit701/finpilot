import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { AuthLayout } from '../components/AuthLayout';
import { MIN_PASSWORD_LENGTH, passwordProblem } from '../auth/passwordRules';

export function RegisterPage() {
  const { register } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});

    const problem = passwordProblem(password);
    if (problem) {
      setFieldErrors({ password: problem });
      return;
    }
    if (password !== confirm) {
      setFieldErrors({ confirm: 'The two passwords do not match.' });
      return;
    }

    // The prototype has one optional "name" field; the API stores first and last.
    const [firstName, ...rest] = name.trim().split(/\s+/).filter(Boolean);
    const lastName = rest.join(' ');

    setSubmitting(true);
    try {
      setMessage(
        await register({
          email,
          password,
          firstName: firstName || undefined,
          lastName: lastName || undefined,
        }),
      );
    } catch (err) {
      if (err instanceof ApiError && err.fields) setFieldErrors(err.fields);
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  if (message) {
    return (
      <AuthLayout>
        <h1>Check your email</h1>
        <p className="muted" style={{ lineHeight: 1.55 }}>
          {message}
        </p>
        <p style={{ textAlign: 'center', marginTop: 16 }}>
          <Link to="/login">Back to log in</Link>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout tabs>
      <form onSubmit={handleSubmit} className="field">
        <label htmlFor="name">Your name (optional)</label>
        <input
          id="name"
          maxLength={100}
          autoComplete="name"
          placeholder="What should we call you?"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />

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
        {fieldErrors.email && <p className="field-error">{fieldErrors.email}</p>}

        <label htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          autoComplete="new-password"
          placeholder={`${MIN_PASSWORD_LENGTH} or more characters`}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        <p className="hint">
          At least {MIN_PASSWORD_LENGTH} characters, with an uppercase letter, a lowercase letter, a digit and a
          special character.
        </p>
        {fieldErrors.password && <p className="field-error">{fieldErrors.password}</p>}

        <label htmlFor="confirm">Confirm password</label>
        <input
          id="confirm"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          required
        />
        {fieldErrors.confirm && <p className="field-error">{fieldErrors.confirm}</p>}

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <button type="submit" className="cta" disabled={submitting}>
          {submitting ? 'Creating account…' : 'Create account'}
        </button>
      </form>
    </AuthLayout>
  );
}
