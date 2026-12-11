import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { confirmFacts, dismissOffer, dismissStaleness, type Declaration } from '../api/declaration';
import { useAuth } from '../auth/AuthContext';
import { formatRupees } from '../money';
import { COPY, copyFns } from './copy';
import { useDeclaration } from './useDeclaration';

function Row({ label, value, sub }: { label: string; value: string; sub?: string | null }) {
  return (
    <Link to="/settings/situation" className="basics-row">
      <span className="basics-label">{label}</span>
      <span className="basics-value">{value}</span>
      {sub ? <span className="basics-sub">{sub}</span> : null}
    </Link>
  );
}

function rows(d: Declaration, dependants: number | null) {
  const cover = (f: Declaration['healthCover']) => (f.value ? copyFns.coverValue(f.value) : COPY.basics.notAdded);
  const obligations = d.obligations.answered
    ? d.obligations.items.length === 0
      ? COPY.basics.saidNone
      : copyFns.paymentsTotal(d.obligations.totalMinor ?? 0, d.obligations.items.length)
    : COPY.basics.notAdded;
  return [
    {
      key: 'saved',
      label: COPY.basics.saved,
      value: d.savedMinor.value === null ? COPY.basics.notAdded : formatRupees(d.savedMinor.value),
      sub: d.savedMinor.value === null ? null : copyFns.added(d.savedMinor.answeredAt),
    },
    { key: 'health', label: COPY.basics.health, value: cover(d.healthCover), sub: null },
    {
      key: 'term',
      label: COPY.basics.term,
      value: cover(d.termCover),
      sub: dependants === null ? null : copyFns.dependants(dependants),
    },
    { key: 'obligations', label: COPY.basics.obligations, value: obligations, sub: null },
  ];
}

/**
 * Home card (14 Nov design review): the declared facts as plain rows with no
 * score, colour coding or order, plus the optional offer to answer questions
 * and the single, dismissible "may have changed" note (Story 4.3).
 */
export function YourBasicsCard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { declaration, status, setDeclaration } = useDeclaration();
  const [busy, setBusy] = useState(false);

  if (status !== 'ready' || !declaration) return null;
  const d = declaration;

  async function run(action: () => Promise<Declaration>) {
    setBusy(true);
    try {
      setDeclaration(await action());
    } catch {
      // The note simply stays; nothing is lost by trying again.
    } finally {
      setBusy(false);
    }
  }

  if (!d.offer.anyAnswered && !d.offer.dismissed) {
    return (
      <section className="card basics-offer" aria-labelledby="offer-title">
        <h2 id="offer-title" className="dash-h2">
          {COPY.offer.title}
        </h2>
        <p className="muted">{COPY.offer.body}</p>
        <div className="basics-actions">
          <button type="button" className="chip" onClick={() => navigate('/declaration')}>
            {COPY.offer.start}
          </button>
          <button type="button" className="chip" disabled={busy} onClick={() => run(dismissOffer)}>
            {COPY.offer.notNow}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="card basics-card" aria-labelledby="basics-title">
      <h2 id="basics-title" className="dash-h2">
        {COPY.basics.title}
      </h2>
      <p className="muted">{COPY.basics.sub}</p>
      <div className="basics-rows">
        {rows(d, user?.dependants ?? null).map((r) => (
          <Row key={r.key} label={r.label} value={r.value} sub={r.sub} />
        ))}
      </div>

      {d.staleness.showPrompt && (
        <div className="basics-stale" role="note">
          <p>{COPY.stale.prompt}</p>
          <div className="basics-actions">
            <button
              type="button"
              className="chip"
              disabled={busy}
              aria-label={COPY.stale.confirmLabel}
              onClick={() => run(() => confirmFacts(d.staleness.agedFacts))}
            >
              {COPY.stale.stillRight}
            </button>
            <Link to="/settings/situation" className="chip chip-link">
              {COPY.stale.review}
            </Link>
            <button
              type="button"
              className="chip"
              disabled={busy}
              aria-label={COPY.stale.hideLabel}
              onClick={() => run(dismissStaleness)}
            >
              {COPY.stale.hide}
            </button>
          </div>
        </div>
      )}

      <p className="basics-edit">
        <Link to="/settings/situation" className="dash-link">
          {d.offer.anyAnswered ? COPY.basics.edit : COPY.basics.add}
        </Link>
      </p>
    </section>
  );
}
