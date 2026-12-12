import { useCallback, useEffect, useRef, useState } from 'react';
import { getDeclaration, type Declaration } from '../api/declaration';

/** Loads the declaration once and lets callers replace it with a newer server response. */
export function useDeclaration() {
  const [declaration, setDeclaration] = useState<Declaration | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const alive = useRef(true);

  const reload = useCallback(() => {
    setStatus((s) => (s === 'ready' ? s : 'loading'));
    getDeclaration()
      .then((d) => {
        if (!alive.current) return;
        setDeclaration(d);
        setStatus('ready');
      })
      .catch(() => {
        if (alive.current) setStatus('error');
      });
  }, []);

  useEffect(() => {
    alive.current = true;
    reload();
    return () => {
      alive.current = false;
    };
  }, [reload]);

  return { declaration, status, setDeclaration, reload };
}
