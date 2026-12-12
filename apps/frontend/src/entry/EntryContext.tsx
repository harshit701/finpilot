import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { AddEntrySheet } from './AddEntrySheet';

interface EntryContextValue {
  /** Opens the add-entry sheet over whatever screen the person is on. */
  openEntry: () => void;
  /** Bumps after every saved entry so lists and totals can refetch. */
  entryVersion: number;
}

const EntryContext = createContext<EntryContextValue | null>(null);

export function EntryProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [entryVersion, setEntryVersion] = useState(0);

  const openEntry = useCallback(() => setOpen(true), []);
  const onSaved = useCallback(() => setEntryVersion((v) => v + 1), []);
  const value = useMemo(() => ({ openEntry, entryVersion }), [openEntry, entryVersion]);

  return (
    <EntryContext.Provider value={value}>
      {children}
      {open && <AddEntrySheet onClose={() => setOpen(false)} onSaved={onSaved} />}
    </EntryContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useEntry(): EntryContextValue {
  const ctx = useContext(EntryContext);
  if (!ctx) throw new Error('useEntry must be used inside EntryProvider');
  return ctx;
}
