import { useSyncExternalStore } from 'react';

/**
 * The URL holds the view, its filters, and the open item (?item=id), so links, refresh and the
 * phone's Back gesture all do what people expect.
 */
export interface Location {
  path: string;
  params: URLSearchParams;
  /** Where to scroll when this entry is shown. */
  scrollY: number;
}

const read = (): Location => ({
  path: window.location.pathname,
  params: new URLSearchParams(window.location.search),
  scrollY: (history.state?.scrollY as number | undefined) ?? 0,
});

let current = read();
const listeners = new Set<() => void>();
const publish = () => {
  current = read();
  listeners.forEach((listener) => listener());
};

history.scrollRestoration = 'manual';
window.addEventListener('popstate', publish);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useLocation = () => useSyncExternalStore(subscribe, () => current);

const depth = () => (history.state?.depth as number | undefined) ?? 0;

export function navigate(to: string, { replace = false } = {}) {
  if (replace) {
    history.replaceState(history.state, '', to);
  } else {
    history.replaceState({ ...history.state, scrollY: window.scrollY }, '');
    history.pushState({ depth: depth() + 1 }, '', to);
  }
  publish();
}

/** Goes back if there's somewhere in the app to go back to. */
export function goBack(fallback: string) {
  if (depth() > 0) history.back();
  else navigate(fallback, { replace: true });
}

/** Changes some query parameters on the current page; null removes one. */
export function setParams(patch: Record<string, string | null>, options?: { replace?: boolean }) {
  const params = new URLSearchParams(current.params);
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === '') params.delete(key);
    else params.set(key, value);
  }
  const search = params.toString().replaceAll('%2C', ',');
  navigate(current.path + (search ? `?${search}` : ''), options);
}

export const sectionPath = (slug: string) => `/?section=${encodeURIComponent(slug)}`;
export const fitPath = (id: string) => `/fits/${id}`;
export const kitPath = (id: string) => `/outfits/${id}`;
