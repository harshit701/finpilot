import { useEffect, useState } from 'react';
import { getMoneyLeaks, hideMoneyLeak, type MoneyLeak } from '../api/leaks';
import { formatDay } from '../dates';
import { formatRupees } from '../money';
import { chargesLine, doubleLine, LEAK_COPY } from './copy';

function LeakLine({ leak, onHide }: { leak: MoneyLeak; onHide: () => void }) {
  const [open, setOpen] = useState(false);
  const text =
    leak.kind === 'bank_charges'
      ? chargesLine(formatRupees(leak.totalMinor), leak.count)
      : doubleLine(formatRupees(leak.amountMinor), leak.merchantKey, formatDay(leak.dates[0]), formatDay(leak.dates[1]));
  return (
    <li>
      <p>{text}</p>
      <button type="button" className="link-btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? LEAK_COPY.hideEntries : LEAK_COPY.showEntries}
      </button>{' '}
      <button type="button" className="link-btn" onClick={onHide}>
        {LEAK_COPY.hideLine}
      </button>
      {open && (
        <ul className="muted">
          {leak.entries.map((e) => (
            <li key={e.id}>
              {formatDay(e.date)} · {formatRupees(e.amountMinor)}
              {e.note ? ` · ${e.note}` : ''}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** Story 12.4 on Home. Hidden when there is nothing to show; silent on failure. */
export function MoneyLeaksCard({ refreshKey }: { refreshKey: number }) {
  const [items, setItems] = useState<MoneyLeak[]>([]);
  const [note, setNote] = useState('');

  useEffect(() => {
    let live = true;
    getMoneyLeaks()
      .then((r) => {
        if (live) setItems(r.items);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [refreshKey]);

  const hide = async (key: string) => {
    setItems((cur) => cur.filter((l) => l.key !== key));
    setNote(LEAK_COPY.hidden);
    try {
      await hideMoneyLeak(key);
    } catch {
      // It returns on the next load if this did not go through.
    }
  };

  return (
    <>
      <div className="sr-only" role="status" aria-live="polite">
        {note}
      </div>
      {items.length > 0 && (
        <section className="card" aria-labelledby="leaks-title">
          <h3 id="leaks-title">{LEAK_COPY.title}</h3>
          <ul>
            {items.map((l) => (
              <LeakLine key={l.key} leak={l} onHide={() => void hide(l.key)} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
