import { useEffect, useRef, useSyncExternalStore } from 'react';
import { api } from '../api/client';
import type { GooglePhotosCredentials, GooglePhotosStatus } from '../types';
import { inApp } from '../utils/device';
import { navigate } from './useRouter';
import { useUI, type GooglePhotosTarget } from './useUI';

/**
 * Whether Google Photos is connected, shared by everything that offers it, and the sign-in itself.
 * On a laptop sign-in happens in a popup that reports back; on a phone (or if the popup is blocked)
 * the whole tab goes to Google and comes back to /?googlePhotos=connected.
 */
interface GooglePhotosState {
  status: GooglePhotosStatus | null;
  /** Why the status couldn't be read. */
  error: string;
  /** Sign-in is open in a popup. */
  connecting: boolean;
  /** Goes up each time a sign-in started here succeeds. */
  connections: number;
}

let state: GooglePhotosState = { status: null, error: '', connecting: false, connections: 0 };
let signingIn = false;
let popupWatch: number | undefined;

const listeners = new Set<() => void>();
const set = (patch: Partial<GooglePhotosState>) => {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

function setStatus(status: GooglePhotosStatus) {
  const arrived = signingIn && status.connected;
  if (arrived) signingIn = false;
  set({ status, error: '', ...(arrived && { connecting: false, connections: state.connections + 1 }) });
}

export async function refreshGooglePhotos() {
  try {
    setStatus(await api.googlePhotos.status());
  } catch (err) {
    set({ error: err instanceof Error ? err.message : String(err) });
  }
}

export async function disconnectGooglePhotos() {
  setStatus(await api.googlePhotos.disconnect());
}

export async function deleteSavedGooglePhotosAlbum(albumId: string) {
  setStatus(await api.googlePhotos.deleteAlbum(albumId));
}

/** True when pasted text is a Google Photos share link (photos.app.goo.gl/… or photos.google.com/share/…). */
export function looksLikeGooglePhotosShareUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    const host = url.hostname.toLowerCase();
    if (host === 'photos.app.goo.gl') return url.pathname.replace(/^\/+|\/+$/g, '').length >= 3;
    if (host === 'goo.gl') return url.pathname.startsWith('/photos/');
    if (host === 'photos.google.com') return /^\/(?:u\/\d+\/)?(?:share|album)\//.test(url.pathname);
    return false;
  } catch {
    return false;
  }
}

/** `watch` re-checks on opening, and whenever you come back to the tab while not yet connected. */
export function useGooglePhotos({ watch = false } = {}) {
  const current = useSyncExternalStore(subscribe, () => state);
  useEffect(() => {
    if (watch || !state.status) void refreshGooglePhotos();
    if (!watch) return;
    const onReturn = () => {
      if (document.visibilityState === 'visible' && !state.status?.connected) void refreshGooglePhotos();
    };
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [watch]);
  return current;
}

/** A window in the middle of this one on a laptop, a new tab on a phone. Null when blocked. */
export function openWindow(url: string, name: string, width: number, height: number): Window | null {
  if (inApp) {
    // The iPhone app hands other sites to Safari, so there's no window to hold on to.
    window.open(url, '_blank');
    return { closed: false, close() {}, focus() {} } as Window;
  }
  if (!isDesktop()) return window.open(url, '_blank');
  const w = Math.min(width, window.screen.availWidth);
  const h = Math.min(height, window.screen.availHeight);
  const left = Math.round(window.screenX + (window.outerWidth - w) / 2);
  const top = Math.round(window.screenY + (window.outerHeight - h) / 2);
  const opened = window.open(url, name, `popup,width=${w},height=${h},left=${left},top=${top}`);
  opened?.focus();
  return opened;
}
const isDesktop = () => window.matchMedia('(min-width: 1024px)').matches;

/* What to do when a sign-in lands back on this app: 'popup', or where the tab was and what it was adding. */
const RETURN_KEY = 'lifelog:google-photos-return';
type Return = { path: string; target: GooglePhotosTarget };

const storage = {
  put: (value: string) => {
    try {
      sessionStorage.setItem(RETURN_KEY, value);
    } catch {
      // Private mode: we come back to the front page instead.
    }
  },
  take: () => {
    try {
      const value = sessionStorage.getItem(RETURN_KEY);
      sessionStorage.removeItem(RETURN_KEY);
      return value;
    } catch {
      return null;
    }
  },
};

/**
 * Starts sign-in. Call it straight from a click. Saves the credentials first when given some.
 * Throws if it couldn't start.
 */
export async function connectGooglePhotos(target: GooglePhotosTarget = {}, credentials?: GooglePhotosCredentials) {
  // Browsers only allow a popup during the click itself, so it opens before we know where it's going.
  // It inherits a copy of this tab's sessionStorage, which tells it what it is if it loses its opener.
  storage.put('popup');
  const popup = isDesktop() && !inApp ? openWindow('', 'lifelog-google-sign-in', 520, 680) : null;
  storage.take();

  set({ connecting: true });
  try {
    if (credentials) setStatus(await api.googlePhotos.saveCredentials(credentials));
    const url = await api.googlePhotos.authUrl();
    signingIn = true;
    if (!popup) {
      storage.put(JSON.stringify({ path: window.location.pathname + window.location.search, target } satisfies Return));
      window.location.assign(url);
      return;
    }
    if (popup.closed) {
      set({ connecting: false });
      return;
    }
    popup.location.href = url;
    window.clearInterval(popupWatch);
    popupWatch = window.setInterval(() => {
      if (!popup.closed) return;
      window.clearInterval(popupWatch);
      void refreshGooglePhotos().then(() => set({ connecting: false }));
    }, 500);
  } catch (err) {
    popup?.close();
    set({ connecting: false });
    throw err;
  }
}

/** Finishes sign-in, however it comes back, and carries on to picking photos. Used once, by the app. */
export function useGooglePhotosReturn(ready: boolean) {
  const { toast, openDialog, dialogs } = useUI();
  const { connections } = useGooglePhotos();

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.data?.type !== 'lifelog:google-photos-auth') return;
      if (event.data.ok) {
        signingIn = true;
        void refreshGooglePhotos();
      } else {
        set({ connecting: false });
        toast(event.data.error || 'Google Photos didn’t connect. Try again.', { tone: 'error' });
      }
    };
    // Back from Google without signing in, with the page restored as it was.
    const onShow = (event: PageTransitionEvent) => event.persisted && set({ connecting: false });
    window.addEventListener('message', onMessage);
    window.addEventListener('pageshow', onShow);
    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('pageshow', onShow);
    };
  }, [toast]);

  const seen = useRef(connections);
  useEffect(() => {
    if (connections === seen.current) return;
    seen.current = connections;
    toast('Connected Google Photos');
    // An open one moves on by itself.
    if (!dialogs.some((d) => d.type === 'google-photos')) openDialog({ type: 'google-photos' });
  }, [connections, dialogs, toast, openDialog]);

  // Waits for the catalogue, so an item that was open is back underneath first.
  useEffect(() => {
    if (!ready) return;
    const params = new URLSearchParams(window.location.search);
    const result = params.get('googlePhotos');
    if (!result) return;
    const message = params.get('message');
    const saved = storage.take();

    const back = saved && saved !== 'popup' ? (JSON.parse(saved) as Return) : null;
    params.delete('googlePhotos');
    params.delete('message');
    navigate(back?.path ?? window.location.pathname + (params.size ? `?${params}` : ''), { replace: true });

    if (result !== 'connected') {
      toast(message || 'Google Photos didn’t connect. Try again.', { tone: 'error' });
    } else if (saved === 'popup') {
      toast('Connected Google Photos. You can close this window.');
      window.close();
    } else {
      toast('Connected Google Photos');
      openDialog({ type: 'google-photos', ...back?.target });
    }
  }, [ready, toast, openDialog]);
}
