import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { formatWeight, type WeightUnit } from '../utils/format';

interface Preferences {
  theme: 'light' | 'dark';
  unit: WeightUnit;
  density: 'editorial' | 'wall';
  railCollapsed: boolean;
  hideSampleNote: boolean;
}

const DEFAULTS: Preferences = {
  theme: 'light',
  unit: 'g',
  density: 'editorial',
  railCollapsed: false,
  hideSampleNote: false,
};

const KEY = 'lifelog:prefs'; // index.html reads this too

function load(): Preferences {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return DEFAULTS;
  }
}

interface PreferencesValue extends Preferences {
  set: (patch: Partial<Preferences>) => void;
  toggleTheme: () => void;
  toggleUnit: () => void;
  weight: (grams: number) => string;
}

const Context = createContext<PreferencesValue | null>(null);

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState(load);

  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', prefs.theme === 'dark' ? '#191A1A' : '#FCFAF6');
    try {
      localStorage.setItem(KEY, JSON.stringify(prefs));
    } catch {
      // Private browsing: preferences just last for this visit.
    }
  }, [prefs]);

  const set = useCallback((patch: Partial<Preferences>) => setPrefs((p) => ({ ...p, ...patch })), []);

  const value = useMemo<PreferencesValue>(
    () => ({
      ...prefs,
      set,
      toggleTheme: () => set({ theme: prefs.theme === 'dark' ? 'light' : 'dark' }),
      toggleUnit: () => set({ unit: prefs.unit === 'g' ? 'oz' : 'g' }),
      weight: (grams) => formatWeight(grams, prefs.unit),
    }),
    [prefs, set],
  );
  return <Context value={value}>{children}</Context>;
}

export function usePreferences() {
  const value = useContext(Context);
  if (!value) throw new Error('usePreferences needs PreferencesProvider');
  return value;
}
