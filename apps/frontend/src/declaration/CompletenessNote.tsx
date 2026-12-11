import { useState } from 'react';
import { dismissCompleteness, type Completeness, type DashboardPeriod } from '../api/dashboard';
import { copyFns } from './copy';

/**
 * Story 6.5: a calm, dismissible note that describes the data, never the
 * person. Its wording comes from the server (src/completeness) so every
 * consumer phrases the same state the same way.
 */
export function CompletenessNote({
  completeness,
  period,
  anchor,
  onDismissed,
}: {
  completeness: Completeness;
  period: DashboardPeriod;
  /** Any date inside the period being shown. */
  anchor: string;
  onDismissed: (next: Completeness) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const message = completeness.message;
  if (completeness.status !== 'may_be_incomplete' || completeness.dismissed || !message) return null;

  async function hide() {
    setBusy(true);
    try {
      onDismissed(await dismissCompleteness(period, anchor));
    } catch {
      // Stays visible; hiding can be tried again.
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card completeness-note" role="note" aria-label={message.title}>
      <h2 className="dash-h2">{message.title}</h2>
      {message.lines.map((line) => (
        <p key={line} className="muted">
          {line}
        </p>
      ))}
      {open && <p className="muted completeness-explain">{message.explain}</p>}
      <div className="basics-actions">
        <button type="button" className="chip" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {copyFns.completenessExplain}
        </button>
        <button type="button" className="chip" disabled={busy} onClick={hide}>
          {copyFns.completenessHide(period)}
        </button>
      </div>
    </section>
  );
}
