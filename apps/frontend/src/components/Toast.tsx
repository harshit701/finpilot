import { useEffect, useState } from 'react';

export interface ToastData {
  /** Changes for every new toast so the timer restarts. */
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface Props {
  toast: ToastData | null;
  onDismiss: () => void;
  /** How long it stays visible. Hovering or focusing it pauses the clock. */
  durationMs?: number;
}

/**
 * A small message above the bottom nav. The live region is always in the page
 * so assistive technology announces what appears inside it.
 */
export function Toast({ toast, onDismiss, durationMs = 10_000 }: Props) {
  const [paused, setPaused] = useState(false);
  const id = toast?.id;

  useEffect(() => {
    if (id === undefined || paused) return;
    const timer = setTimeout(onDismiss, durationMs);
    return () => clearTimeout(timer);
  }, [id, paused, durationMs, onDismiss]);

  return (
    <div className="toast-region" role="status" aria-live="polite">
      {toast && (
        <div
          className="toast"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
        >
          <span>{toast.message}</span>
          {toast.actionLabel && toast.onAction && (
            <button type="button" className="toast-action" onClick={toast.onAction}>
              {toast.actionLabel}
            </button>
          )}
          <button type="button" className="toast-close" aria-label="Dismiss message" onClick={onDismiss}>
            <span aria-hidden="true">×</span>
          </button>
        </div>
      )}
    </div>
  );
}
