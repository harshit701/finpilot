import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { listEducation, type EducationItem } from '../api/understanding';
import { ExplainDialog } from '../understanding/ExplainDialog';
import { COPY } from '../understanding/copy';

function Tag({ state }: { state: EducationItem['state'] }) {
  if (state === 'seen') return null;
  return <span className="learn-tag">{state === 'new' ? COPY.tagNew : COPY.tagUpdated}</span>;
}

function Group({
  title,
  items,
  onOpen,
}: {
  title: string;
  items: EducationItem[];
  onOpen: (key: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby={`learn-${items[0].group}`}>
      <h2 id={`learn-${items[0].group}`} className="learn-h2">
        {title}
      </h2>
      <div className="card learn-list">
        {items.map((i) => (
          <button key={i.contentKey} type="button" className="learn-row" onClick={() => onOpen(i.contentKey)}>
            <span className="learn-row-text">
              <b>{i.title}</b>
              {i.summary && <span className="muted">{i.summary}</span>}
            </span>
            <Tag state={i.state} />
          </button>
        ))}
      </div>
    </section>
  );
}

/**
 * Learn (Stories 7.2, 7.4, 7.5): every explanation, always listed, in no
 * required order. The only marks are New and Updated; nothing counts what has
 * been read, so there is no progress to complete.
 */
export function LearnPage() {
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState<EducationItem[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [tick, setTick] = useState(0);
  const seq = useRef(0);
  const open = params.get('read');

  useEffect(() => {
    const mine = ++seq.current;
    listEducation()
      .then((res) => {
        if (mine !== seq.current) return;
        setItems(res.items);
        setStatus('ready');
      })
      .catch(() => {
        if (mine === seq.current) setStatus('error');
      });
  }, [tick]);

  const setOpen = useCallback(
    (key: string | null) => {
      setParams(
        (cur) => {
          const p = new URLSearchParams(cur);
          if (key) p.set('read', key);
          else p.delete('read');
          return p;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  return (
    <div className="page-pad learn-page">
      <h1>{COPY.learnTitle}</h1>
      <p className="muted learn-intro">{COPY.learnIntro}</p>

      {status === 'loading' && (
        <div className="card" role="status" aria-busy="true">
          <span className="sr-only">{COPY.loadingExplanation}</span>
          <span className="sk learn-sk" aria-hidden="true" />
        </div>
      )}
      {status === 'error' && (
        <div className="card">
          <p>{COPY.learnUnavailable}</p>
          <button type="button" className="link-btn" onClick={() => setTick((n) => n + 1)}>
            {COPY.tryAgain}
          </button>
        </div>
      )}
      {status === 'ready' && (
        <>
          <Group title={COPY.essentialsHeading} items={items.filter((i) => i.group === 'essentials')} onOpen={setOpen} />
          <Group title={COPY.conceptsHeading} items={items.filter((i) => i.group === 'concepts')} onOpen={setOpen} />
          <p className="muted learn-footer">{COPY.learnFooter}</p>
        </>
      )}

      {open && (
        <ExplainDialog
          contentKey={open}
          inLearn
          onClose={() => {
            setOpen(null);
            setTick((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}
