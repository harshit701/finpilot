import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { ALL_OFF, getFeatures, type Features } from '../api/features';

const FeaturesContext = createContext<Features>(ALL_OFF);

/**
 * Reads the server's Epic 12 switches once per signed-in visit. Until they
 * arrive, and if the call fails, everything is off, so the app behaves
 * exactly as it did before Epic 12.
 */
export function FeaturesProvider({ children }: { children: ReactNode }) {
  const [features, setFeatures] = useState<Features>(ALL_OFF);
  useEffect(() => {
    let cancelled = false;
    getFeatures()
      .then((f) => {
        if (!cancelled) setFeatures({ ...ALL_OFF, ...f });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return <FeaturesContext.Provider value={features}>{children}</FeaturesContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useFeatures(): Features {
  return useContext(FeaturesContext);
}
