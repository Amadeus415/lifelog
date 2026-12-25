import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { notifyOverlay } from '../utils/device';

/** Open overlays, oldest first. Only the top one hears the keyboard. */
const stack: symbol[] = [];

export const overlayOpen = () => stack.length > 0;

/** Registers an overlay and handles Escape for it while it's on top. Returns a check for "am I on top". */
export function useOverlay(onEscape: () => void): () => boolean {
  const id = useRef(Symbol()).current;
  const handler = useRef(onEscape);
  useLayoutEffect(() => {
    handler.current = onEscape;
  });
  useEffect(() => {
    stack.push(id);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || stack.at(-1) !== id) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      handler.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      stack.splice(stack.indexOf(id), 1);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [id]);
  return () => stack.at(-1) === id;
}

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled):not([type=hidden]), textarea:not(:disabled), [tabindex="0"]';

/** Keeps Tab inside, moves focus in on open, and puts it back on close. */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, isTop: () => boolean) {
  const check = useRef(isTop);
  // Read on first render, before an autoFocus inside can move it.
  const [before] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    if (!root.contains(document.activeElement)) root.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !check.current()) return;
      const targets = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      const first = targets[0];
      const last = targets.at(-1);
      if (!first || !last) return;
      const active = document.activeElement;
      if (event.shiftKey ? active === first || active === root : active === last) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [ref, before]);
}

let locks = 0;
export function useScrollLock() {
  useEffect(() => {
    locks += 1;
    if (locks === 1) {
      document.documentElement.dataset.locked = '';
      notifyOverlay(true);
    }
    return () => {
      locks -= 1;
      if (!locks) {
        delete document.documentElement.dataset.locked;
        notifyOverlay(false);
      }
    };
  }, []);
}
