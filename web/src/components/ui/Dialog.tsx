import { X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useFocusTrap, useOverlay, useScrollLock } from '../../hooks/useOverlay';
import { cx } from '../../utils/format';
import { IconButton } from './Button';

interface DialogContext {
  close: () => void;
  drag: {
    onPointerDown: (e: PointerEvent) => void;
    onPointerMove: (e: PointerEvent) => void;
    onPointerUp: (e: PointerEvent) => void;
    onPointerCancel: (e: PointerEvent) => void;
  };
}
const Context = createContext<DialogContext | null>(null);

/** Closes the surrounding dialog, playing its exit first. */
export const useCloseDialog = () => useContext(Context)!.close;

const EXIT_MS = 170;

interface DialogProps {
  label: string;
  onClose: () => void;
  /** Ask before losing work: return false to stay open. */
  canClose?: () => boolean | Promise<boolean>;
  /** `sheet` rises from the bottom on phones; `full` covers the screen there; `top` hangs near the top. */
  variant?: 'sheet' | 'full' | 'top';
  /** Desktop size. */
  className?: string;
  children: ReactNode;
}

export function Dialog({ label, onClose, canClose, variant = 'sheet', className = 'lg:w-[480px]', children }: DialogProps) {
  const panel = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState(false);
  const latest = useRef({ onClose, canClose });
  useEffect(() => {
    latest.current = { onClose, canClose };
  });

  const close = useCallback(() => setClosing(true), []);
  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(() => latest.current.onClose(), EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [closing]);

  const dismiss = useCallback(async () => {
    if ((await latest.current.canClose?.()) !== false) close();
  }, [close]);

  const isTop = useOverlay(() => void dismiss());
  useFocusTrap(panel, isTop);
  useScrollLock();

  // Pull the header down to dismiss, on touch.
  const start = useRef<{ y: number; at: number } | null>(null);
  const settle = (event: PointerEvent) => {
    if (!start.current || !panel.current) return;
    const distance = event.clientY - start.current.y;
    const speed = distance / (event.timeStamp - start.current.at || 1);
    start.current = null;
    panel.current.style.transform = '';
    if (event.type !== 'pointercancel' && (distance > 130 || (distance > 30 && speed > 0.5))) void dismiss();
  };
  const drag: DialogContext['drag'] = {
    onPointerDown: (event) => {
      if (event.pointerType !== 'touch' || variant !== 'sheet' || (event.target as HTMLElement).closest('button')) return;
      start.current = { y: event.clientY, at: event.timeStamp };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event) => {
      if (start.current && panel.current)
        panel.current.style.transform = `translateY(${Math.max(0, event.clientY - start.current.y)}px)`;
    },
    onPointerUp: settle,
    onPointerCancel: settle,
  };

  return createPortal(
    <Context value={{ close, drag }}>
      <div
        data-closing={closing ? '' : undefined}
        className={cx(
          'fixed inset-0 bottom-(--keyboard) z-50 flex justify-center',
          variant === 'top' ? 'items-start lg:pt-[14vh]' : 'items-end lg:items-center',
        )}
      >
        <div className="scrim fixed inset-0 bg-scrim" onClick={() => void dismiss()} />
        <div
          ref={panel}
          role="dialog"
          aria-modal="true"
          aria-label={label}
          tabIndex={-1}
          className={cx(
            'relative flex w-full flex-col overflow-hidden bg-card shadow-float outline-none lg:rounded-2xl lg:border lg:max-w-[94vw]',
            variant === 'sheet' && 'panel max-h-[min(92dvh,100%)] rounded-t-3xl lg:max-h-[88vh]',
            variant === 'full' && 'panel-full h-full',
            variant === 'top' && 'panel-full pt-safe h-full lg:h-auto lg:max-h-[64vh] lg:pt-0',
            className,
          )}
        >
          {children}
        </div>
      </div>
    </Context>,
    document.body,
  );
}

export function DialogHeader({ title, children }: { title: string; children?: ReactNode }) {
  const { close, drag } = useContext(Context)!;
  return (
    <header {...drag} className="relative flex shrink-0 touch-none items-center gap-2 border-b py-3 pr-3 pl-5 max-lg:pt-6 select-none">
      <span aria-hidden className="absolute top-2.5 left-1/2 h-1 w-9 -translate-x-1/2 rounded-full bg-line-strong lg:hidden" />
      <h2 className="mr-auto truncate text-base font-semibold">{title}</h2>
      {children}
      <IconButton icon={X} label="Close" onClick={close} />
    </header>
  );
}

export const DialogBody = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={cx('min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5', className)}>{children}</div>
);

export const DialogFooter = ({ children }: { children: ReactNode }) => (
  <footer className="pb-safe typing:pb-3 flex shrink-0 items-center justify-end gap-2 border-t px-5 pt-3 lg:pb-3">{children}</footer>
);
