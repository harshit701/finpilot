import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { DashboardPeriod } from '../api/dashboard';
import { dismissObservation, getObservations, type Observation } from '../api/understanding';
import { ExplainDialog } from './ExplainDialog';
import { COPY } from './copy';

/** Link into History for exactly the entries an observation is based on. */
function evidenceHref(o: Observation): string {
  const p = new URLSearchParams({ from: o.evidence.from, to: o.evidence.to });
  if (o.evidence.direction) p.set('direction', o.evidence.direction);
  if (o.evidence.categoryId) p.set('category', o.evidence.categoryId);
  return `/history?${p.toString()}`;
}

interface Props {
  period: DashboardPeriod;
  anchor?: string;
  /** Changes whenever entries do, so an edit or a delete is reflected straight away. */
  refreshKey: number;
}

/**
 * Story 7.3 on Home. Usually shows nothing, which is the point: an
 * observation appears only when its rule has enough data to be right. Shows
 * no placeholder, no loading box and no error: a failure here is silent
 * because the dashboard above it stands on its own.
 */
export function ObservationsSection({ period, anchor, refreshKey }: Props) {
  const [items, setItems] = useState<Observation[]>([]);
  const [explaining, setExplaining] = useState<Observation | null>(null);
  const [note, setNote] = useState('');
  const seq = useRef(0);

  useEffect(() => {
    const mine = ++seq.current;
    getObservations(period, anchor)
      .then((res) => {
        if (mine === seq.current) setItems(res.items);
      })
      .catch(() => {
        if (mine === seq.current) setItems([]);
      });
  }, [period, anchor, refreshKey]);

  const hide = async (o: Observation) => {
    setItems((cur) => cur.filter((x) => x.key !== o.key));
    setNote(COPY.hidden);
    try {
      await dismissObservation(o.key);
    } catch {
      // It returns on the next load if this did not go through; nothing is lost.
    }
  };

  return (
    <>
      <div className="sr-only" role="status" aria-live="polite">
        {note}
      </div>
      {items.map((o) => (
        <section key={o.key} className="card obs-card" aria-label={COPY.observationsHeading}>
          <p className="obs-eyebrow">
            <span className="obs-dot" aria-hidden="true" />
            {COPY.observationsHeading}
          </p>
          <p className="obs-text">{o.text}</p>
          <p className="muted obs-basis">
            {o.basedOn}
            {o.dataNote ? ` ${o.dataNote}` : ''}
          </p>
          <div className="obs-actions">
            <Link to={evidenceHref(o)} className="obs-btn">
              {COPY.seeEntries}
            </Link>
            {o.explain && o.explain.prominence !== 'hidden' && (
              <button
                type="button"
                className={o.explain.prominence === 'reduced' ? 'link-btn' : 'obs-btn'}
                onClick={() => setExplaining(o)}
              >
                {COPY.explainThis}
              </button>
            )}
            <button type="button" className="link-btn" onClick={() => void hide(o)}>
              {COPY.hide}
            </button>
          </div>
        </section>
      ))}
      {explaining?.explain && (
        <ExplainDialog
          contentKey={explaining.explain.contentKey}
          allowStop
          onClose={() => setExplaining(null)}
          onStopped={() =>
            setItems((cur) =>
              cur.map((x) =>
                x.explain && x.explain.contentKey === explaining.explain?.contentKey
                  ? { ...x, explain: { ...x.explain, prominence: 'hidden' as const } }
                  : x,
              ),
            )
          }
        />
      )}
    </>
  );
}
