import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Kit, Section } from '../types';
import { setParams } from './useRouter';

export interface Toast {
  id: number;
  message: string;
  tone: 'default' | 'error';
  action?: { label: string; onClick: () => void };
}

export interface ConfirmOptions {
  title: string;
  body?: string;
  confirmLabel: string;
}

export interface GooglePhotosTarget {
  /** Add the photos to this item instead of cataloguing new ones. */
  itemId?: string;
  /** Defaults to the sections being looked at. */
  initialSectionIds?: string[];
  /** A Google Photos share link to load straight away (e.g. pasted into the app). */
  initialUrl?: string;
}

/** Every overlay except the open item, which lives in the URL. */
export type DialogSpec =
  | { type: 'add'; files?: File[] }
  | ({ type: 'google-photos'; onImported?: () => void } & GooglePhotosTarget)
  | { type: 'palette' }
  | { type: 'settings' }
  | { type: 'filters' }
  | { type: 'section-form'; section?: Section; onCreated?: (section: Section) => void }
  | { type: 'assign-sections'; itemIds: string[] }
  | { type: 'kit-form'; kit?: Kit; itemIds?: string[]; defaultType?: Kit['type'] }
  | { type: 'pick-kit'; itemIds: string[] }
  | { type: 'pick-items'; kitId: string }
  | { type: 'add-fit'; files?: File[] }
  | { type: 'pick-worn'; fitId: string }
  | { type: 'about' }
  | { type: 'confirm'; options: ConfirmOptions; resolve: (ok: boolean) => void };

/** What "add" means here: a fit among the fits, an item anywhere else. */
export const onFits = (path: string) => path.startsWith('/fits');
export const addDialog = (path: string, files?: File[]): DialogSpec => ({ type: onFits(path) ? 'add-fit' : 'add', files });

interface UIValue {
  toasts: Toast[];
  toast: (message: string, options?: Partial<Pick<Toast, 'tone' | 'action'>>) => void;
  dismissToast: (id: number) => void;

  dialogs: Array<DialogSpec & { key: number }>;
  openDialog: (dialog: DialogSpec) => void;
  closeDialog: (key: number) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;

  query: string;
  setQuery: (query: string) => void;

  /** null when not selecting. */
  selection: ReadonlySet<string> | null;
  setSelection: (ids: ReadonlySet<string> | null) => void;
  toggleSelected: (id: string) => void;

  /** The list an item was opened from, so arrows can step through it. */
  browseIds: string[];
  openItem: (id: string, browseIds?: string[]) => void;
}

const Context = createContext<UIValue | null>(null);
let nextId = 1;

export function UIProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dialogs, setDialogs] = useState<UIValue['dialogs']>([]);
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState<ReadonlySet<string> | null>(null);
  const [browseIds, setBrowseIds] = useState<string[]>([]);
  const timers = useRef(new Map<number, number>());

  const dismissToast = useCallback((id: number) => {
    window.clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback<UIValue['toast']>(
    (message, { tone = 'default', action } = {}) => {
      const id = nextId++;
      // Repeats replace each other rather than stacking up.
      setToasts((list) => [...list.filter((t) => t.message !== message).slice(-2), { id, message, tone, action }]);
      timers.current.set(id, window.setTimeout(() => dismissToast(id), action || tone === 'error' ? 6000 : 2800));
    },
    [dismissToast],
  );

  const openDialog = useCallback((dialog: DialogSpec) => setDialogs((list) => [...list, { ...dialog, key: nextId++ }]), []);
  const closeDialog = useCallback((key: number) => setDialogs((list) => list.filter((d) => d.key !== key)), []);
  const confirm = useCallback(
    (options: ConfirmOptions) => new Promise<boolean>((resolve) => openDialog({ type: 'confirm', options, resolve })),
    [openDialog],
  );

  // Going back leaves whatever was open on top.
  useEffect(() => {
    const clear = () => setDialogs([]);
    window.addEventListener('popstate', clear);
    return () => window.removeEventListener('popstate', clear);
  }, []);

  const toggleSelected = useCallback((id: string) => {
    setSelection((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);

  const openItem = useCallback((id: string, ids: string[] = []) => {
    setBrowseIds(ids);
    setParams({ item: id });
  }, []);

  const value = useMemo<UIValue>(
    () => ({
      toasts, toast, dismissToast, dialogs, openDialog, closeDialog, confirm, query, setQuery, selection, setSelection,
      toggleSelected, browseIds, openItem,
    }),
    [toasts, toast, dismissToast, dialogs, openDialog, closeDialog, confirm, query, selection, toggleSelected, browseIds, openItem],
  );
  return <Context value={value}>{children}</Context>;
}

export function useUI() {
  const value = useContext(Context);
  if (!value) throw new Error('useUI needs UIProvider');
  return value;
}
