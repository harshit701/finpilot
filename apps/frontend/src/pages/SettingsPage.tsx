import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { resendVerification } from '../api/auth';
import { ApiError } from '../api/client';
import { updateProfile, type ProfileUpdate } from '../api/users';
import { useAuth } from '../auth/AuthContext';
import { setSession } from '../auth/session';
import { paiseToRupees, rupeesToPaise } from '../money';
import type { AuthenticatedUser, IncomeRegularity } from '../types/auth';
import { Select } from '../components/Select';
import { COPY as PRIVACY_COPY } from '../privacy/copy';

function ProfileForm({
  user,
  saved,
  onSaved,
}: {
  user: AuthenticatedUser;
  saved: boolean;
  onSaved: (saved: boolean) => void;
}) {
  const [firstName, setFirstName] = useState(user.firstName ?? '');
  const [lastName, setLastName] = useState(user.lastName ?? '');
  const [income, setIncome] = useState(user.monthlyIncomeMinor == null ? '' : paiseToRupees(user.monthlyIncomeMinor));
  const [regularity, setRegularity] = useState<IncomeRegularity | ''>(user.incomeRegularity ?? '');
  const [dependants, setDependants] = useState(user.dependants == null ? '' : String(user.dependants));
  const [email, setEmail] = useState(user.email);
  const [currentPassword, setCurrentPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const emailChanged = email.trim().toLowerCase() !== user.email;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    onSaved(false);

    const body: ProfileUpdate = {
      firstName: firstName.trim() || null,
      lastName: lastName.trim() || null,
      incomeRegularity: regularity || null,
    };

    if (income.trim() === '') {
      body.monthlyIncomeMinor = null;
    } else {
      const paise = rupeesToPaise(income);
      if (paise === null) {
        setError('Enter income as a number, for example 60000 or 60000.50.');
        return;
      }
      body.monthlyIncomeMinor = paise;
    }

    if (dependants.trim() === '') {
      body.dependants = null;
    } else if (/^\d+$/.test(dependants.trim())) {
      body.dependants = Number(dependants);
    } else {
      setError('Dependants must be a whole number, or left blank.');
      return;
    }

    if (emailChanged) {
      body.email = email.trim();
      body.currentPassword = currentPassword;
    }

    setSubmitting(true);
    try {
      const { user: updated } = await updateProfile(body);
      setSession({ user: updated });
      setCurrentPassword('');
      onSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="field card">
      <b className="num" style={{ fontSize: 18 }}>
        About you
      </b>
      <p className="hint">Everything here is optional. FinPilot works fully if you leave it blank.</p>

      <label htmlFor="firstName">First name</label>
      <input id="firstName" maxLength={50} value={firstName} onChange={(e) => setFirstName(e.target.value)} />

      <label htmlFor="lastName">Last name</label>
      <input id="lastName" maxLength={50} value={lastName} onChange={(e) => setLastName(e.target.value)} />

      <label htmlFor="income">Monthly income in ₹</label>
      <input id="income" inputMode="decimal" value={income} onChange={(e) => setIncome(e.target.value)} />

      <label htmlFor="regularity">Is your income regular?</label>
      <Select
        id="regularity"
        value={regularity}
        onChange={(v) => setRegularity(v as IncomeRegularity | '')}
        options={[
          { value: '', label: 'Not stated' },
          { value: 'REGULAR', label: 'About the same each month' },
          { value: 'IRREGULAR', label: 'It varies' },
        ]}
      />

      <label htmlFor="dependants">People who depend on your income</label>
      <input
        id="dependants"
        inputMode="numeric"
        value={dependants}
        onChange={(e) => setDependants(e.target.value)}
      />
      <p className="hint">Enter 0 if nobody does. Leave blank if you would rather not say.</p>

      <label htmlFor="email">Email</label>
      <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />

      {emailChanged && (
        <>
          <label htmlFor="currentPassword">Current password</label>
          <input
            id="currentPassword"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
          <p className="hint">Needed to change your email. We will send a link to the new address.</p>
        </>
      )}

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {saved && (
        <p className="muted" role="status" style={{ marginTop: 12 }}>
          Saved.
        </p>
      )}

      <button type="submit" className="cta" disabled={submitting}>
        {submitting ? 'Saving…' : 'Save'}
      </button>
    </form>
  );
}

function VerificationCard() {
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleResend() {
    setBusy(true);
    try {
      setMessage((await resendVerification()).message);
    } catch (err) {
      setMessage(
        err instanceof ApiError && err.status === 429
          ? 'Please wait a while before asking for another link.'
          : 'Something went wrong. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <b className="num" style={{ fontSize: 18 }}>
        Confirm your email
      </b>
      <p className="muted" style={{ lineHeight: 1.5, marginTop: 6 }}>
        We sent a link to your address. Confirming keeps your account safe. Nothing is blocked until you do.
      </p>
      <button type="button" className="link-btn" onClick={handleResend} disabled={busy}>
        Send it again
      </button>
      {message && (
        <p className="muted" role="status">
          {message}
        </p>
      )}
    </div>
  );
}

export function SettingsPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  // Lives here because the form remounts when the saved user comes back.
  const [saved, setSaved] = useState(false);

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  if (!user) return null;

  return (
    <div className="page-pad">
      <h1>Settings</h1>
      <div style={{ marginTop: 16 }}>
        {!user.isEmailVerified && <VerificationCard />}
        <ProfileForm key={user.updatedAt} user={user} saved={saved} onSaved={setSaved} />
        <div className="card">
          <Link to="/settings/situation">Your situation</Link>
          <p className="muted" style={{ marginTop: 4 }}>
            Insurance, money set aside and regular payments. All optional, and you can change them any time.
          </p>
        </div>
        <div className="card">
          <Link to="/settings/categories">Categories</Link>
          <p className="muted" style={{ marginTop: 4 }}>
            Rename, add or remove the categories your entries use.
          </p>
        </div>
        <div className="card">
          <Link to="/settings/privacy">{PRIVACY_COPY.settingsTitle}</Link>
          <p className="muted" style={{ marginTop: 4 }}>
            {PRIVACY_COPY.settingsBlurb}
          </p>
        </div>
        <div className="card">
          <button type="button" className="cta" style={{ marginTop: 0 }} onClick={handleLogout}>
            Log out
          </button>
        </div>
      </div>
    </div>
  );
}
