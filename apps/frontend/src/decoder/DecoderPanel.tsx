import { useState } from 'react';
import { decodeEntry, type DecodedCode } from '../api/decoder';
import { DECODER_COPY } from './copy';

/** Story 12.3: "What does this mean?" for one entry, opened on request. */
export function DecoderPanel({ transactionId }: { transactionId: string }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'unavailable'>('idle');
  const [items, setItems] = useState<DecodedCode[]>([]);
  const [unknown, setUnknown] = useState<string[]>([]);

  const toggle = async () => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    if (status === 'ready') return;
    setStatus('loading');
    try {
      const res = await decodeEntry(transactionId);
      setItems(res.items);
      setUnknown(res.unknownCodes);
      setStatus('ready');
    } catch {
      setStatus('unavailable');
    }
  };

  return (
    <div className="decoder">
      <button type="button" className="link-btn" aria-expanded={open} onClick={() => void toggle()}>
        {open ? DECODER_COPY.hide : DECODER_COPY.open}
      </button>
      {open && (
        <div role="region" aria-live="polite" className="decoder-body">
          {status === 'loading' && <p className="muted">{DECODER_COPY.loading}</p>}
          {status === 'unavailable' && <p className="muted">{DECODER_COPY.unavailable}</p>}
          {status === 'ready' &&
            items.map((it) => (
              <div key={it.contentKey}>
                <b>{it.title}</b>
                {it.paragraphs.map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
              </div>
            ))}
          {status === 'ready' &&
            unknown.map((code) => (
              <p key={code} className="muted">
                {DECODER_COPY.unknown(code)}
              </p>
            ))}
        </div>
      )}
    </div>
  );
}
