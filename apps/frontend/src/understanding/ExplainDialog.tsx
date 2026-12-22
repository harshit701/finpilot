import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { getEducation, stopSuggesting, type EducationArticle } from '../api/understanding';
import { COPY } from './copy';
import { useFeatures } from '../features/FeaturesContext';
import { LessonChecks } from '../checks/QuestionList';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled])';

/** Escape closes; Tab wraps inside the dialog so focus never lands behind it. */
function dialogKeys(e: KeyboardEvent<HTMLElement>, onEscape: () => void) {
  if (e.key === 'Escape') {
    e.stopPropagation();
    onEscape();
    return;
  }
  if (e.key !== 'Tab') return;
  const nodes = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE));
  if (nodes.length === 0) return;
  const first = nodes[0];
  const last = nodes[nodes.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

interface Props {
  contentKey: string;
  onClose: () => void;
  /** Offer "stop suggesting this", for surfaces that volunteer the explanation. */
  allowStop?: boolean;
  onStopped?: () => void;
  /** Already on the Learn screen, so there is no need to point at it. */
  inLearn?: boolean;
}

/**
 * One explanation, opened on request. Deliberate retrieval always answers: a
 * failure here is stated calmly and never leaves an empty box or a raw key.
 */
export function ExplainDialog({ contentKey, onClose, allowStop, onStopped, inLearn }: Props) {
  const { lessonChecks } = useFeatures();
  const [article, setArticle] = useState<EducationArticle | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [stopped, setStopped] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const opener = useRef<Element | null>(document.activeElement);

  useEffect(() => {
    let live = true;
    getEducation(contentKey)
      .then((a) => {
        if (!live) return;
        setArticle(a);
        setStatus('ready');
      })
      .catch(() => {
        if (live) setStatus('unavailable');
      });
    return () => {
      live = false;
    };
  }, [contentKey]);

  useEffect(() => {
    closeRef.current?.focus();
    const from = opener.current;
    return () => {
      if (from instanceof HTMLElement) from.focus();
    };
  }, []);

  const stop = async () => {
    try {
      await stopSuggesting(contentKey);
      setStopped(true);
      onStopped?.();
    } catch {
      // Nothing is lost if this does not go through; the explanation stays reachable.
    }
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal card explain-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="explain-title"
        onKeyDown={(e) => dialogKeys(e, onClose)}
      >
        <h2 className="num explain-title" id="explain-title">
          {article?.title ?? ' '}
        </h2>
        <div className="explain-body" aria-live="polite" aria-busy={status === 'loading'}>
          {status === 'loading' && <p className="muted">{COPY.loadingExplanation}</p>}
          {status === 'unavailable' && <p>{COPY.explanationUnavailable}</p>}
          {status === 'ready' && article?.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
          {status === 'ready' && lessonChecks && <LessonChecks lessonKey={contentKey} />}
        </div>
        {stopped && <p className="muted explain-note">{COPY.stopped}</p>}
        <div className="explain-actions">
          {!inLearn && (
            <Link to="/learn" className="dash-link" onClick={onClose}>
              {COPY.moreInLearn}
            </Link>
          )}
          {allowStop && status === 'ready' && !stopped && (
            <button type="button" className="link-btn" onClick={stop}>
              {COPY.stopSuggesting}
            </button>
          )}
          <button type="button" className="cta explain-close" ref={closeRef} onClick={onClose}>
            {COPY.close}
          </button>
        </div>
      </div>
    </div>
  );
}

/** A "?" next to a figure. Opens the explanation for it, and nothing else. */
export function HelpButton({ contentKey, label }: { contentKey: string; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="help-btn" aria-label={label} onClick={() => setOpen(true)}>
        <span aria-hidden="true">?</span>
      </button>
      {open && <ExplainDialog contentKey={contentKey} onClose={() => setOpen(false)} />}
    </>
  );
}
