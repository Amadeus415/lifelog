/** What the iPhone app (ios/) offers beyond a browser. Undefined everywhere else. */
type BridgeMessage = 'tap' | 'change-server' | 'retry' | 'refreshed' | 'overlay:open' | 'overlay:close';

interface AppBridge {
  postMessage: (message: BridgeMessage) => void;
}

const bridge = (window as { webkit?: { messageHandlers?: { lifelog?: AppBridge } } }).webkit?.messageHandlers?.lifelog;

export const inApp = bridge !== undefined;

export const changeServer = () => bridge?.postMessage('change-server');
export const resetOffline = () => bridge?.postMessage('retry');
export const notifyRefreshed = () => bridge?.postMessage('refreshed');
export const notifyOverlay = (open: boolean) => bridge?.postMessage(open ? 'overlay:open' : 'overlay:close');

/** A small tap you can feel. */
export function haptic() {
  if (bridge) bridge.postMessage('tap');
  else navigator.vibrate?.(10);
}

const isField = (target: EventTarget | null) => target instanceof HTMLElement && target.matches('input:not([type=file]), textarea');

/**
 * Makes room for a phone's keyboard. While a field has focus the tab bar steps aside, and in
 * browsers that lay the keyboard over the page, --keyboard says how much of it is covered.
 */
export function watchKeyboard() {
  if (!window.matchMedia('(pointer: coarse)').matches) return;
  const root = document.documentElement;
  const view = window.visualViewport;
  const measure = () => {
    const covered = view && view.scale === 1 ? Math.max(0, window.innerHeight - view.height - view.offsetTop) : 0;
    root.style.setProperty('--keyboard', `${Math.round(covered)}px`);
  };
  document.addEventListener('focusin', (event) => {
    if (isField(event.target)) root.dataset.typing = '';
  });
  document.addEventListener('focusout', (event) => {
    if (!isField(event.relatedTarget)) delete root.dataset.typing;
  });
  view?.addEventListener('resize', measure);
  view?.addEventListener('scroll', measure);
}
