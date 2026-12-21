import { Check, type LucideIcon } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useOverlay } from '../../hooks/useOverlay';
import { cx } from '../../utils/format';

interface TriggerProps {
  ref: RefObject<HTMLButtonElement | null>;
  onClick: () => void;
  'aria-haspopup': 'menu';
  'aria-expanded': boolean;
}

interface MenuProps {
  trigger: (props: TriggerProps) => ReactNode;
  children: ReactNode;
  align?: 'start' | 'end';
  width?: number;
}

export function Menu({ trigger, children, align = 'end', width = 208 }: MenuProps) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <>
      {trigger({ ref: anchor, onClick: () => setOpen((o) => !o), 'aria-haspopup': 'menu', 'aria-expanded': open })}
      {open && (
        <MenuPanel anchor={anchor} align={align} width={width} onClose={() => setOpen(false)}>
          {children}
        </MenuPanel>
      )}
    </>
  );
}

function MenuPanel({
  anchor, align, width, onClose, children,
}: { anchor: RefObject<HTMLButtonElement | null>; onClose: () => void; children: ReactNode } & Required<Pick<MenuProps, 'align' | 'width'>>) {
  const panel = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number; origin: string } | null>(null);
  useOverlay(onClose);

  useLayoutEffect(() => {
    const rect = anchor.current!.getBoundingClientRect();
    const height = panel.current!.offsetHeight;
    const left = align === 'end' ? rect.right - width : rect.left;
    const above = rect.bottom + height + 14 > window.innerHeight && rect.top > height + 14;
    setPosition({
      left: Math.max(8, Math.min(left, window.innerWidth - width - 8)),
      top: above ? rect.top - height - 6 : rect.bottom + 6,
      origin: `${above ? 'bottom' : 'top'} ${align === 'end' ? 'right' : 'left'}`,
    });
  }, [anchor, align, width]);

  useEffect(() => {
    const trigger = anchor.current;
    const items = () => [...panel.current!.querySelectorAll<HTMLElement>('[role^=menuitem]')];
    (items().find((el) => el.getAttribute('aria-checked') === 'true') ?? items()[0])?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Tab') return onClose();
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      event.stopPropagation();
      const list = items();
      const at = list.indexOf(document.activeElement as HTMLElement);
      list.at((at + (event.key === 'ArrowDown' ? 1 : -1)) % list.length)?.focus();
    };
    const onPointerDown = (event: Event) => {
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !trigger?.contains(target)) onClose();
    };
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('resize', onClose);
      trigger?.focus({ preventScroll: true });
    };
    // Set up once per opening; onClose only flips local state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return createPortal(
    <div
      ref={panel}
      role="menu"
      onClick={onClose}
      className="fixed z-[70] max-h-[60vh] animate-[pop-in_0.14s_var(--ease-out)] overflow-y-auto rounded-xl border bg-card p-1.5 shadow-float"
      style={{ width, left: position?.left, top: position?.top, transformOrigin: position?.origin, visibility: position ? 'visible' : 'hidden' }}
    >
      {children}
    </div>,
    document.body,
  );
}

interface MenuItemProps {
  icon?: LucideIcon;
  children: ReactNode;
  onSelect: () => void;
  /** Set for a choice among options. */
  selected?: boolean;
  danger?: boolean;
  disabled?: boolean;
}

export function MenuItem({ icon: Icon, children, onSelect, selected, danger, disabled }: MenuItemProps) {
  return (
    <button
      type="button"
      role={selected === undefined ? 'menuitem' : 'menuitemradio'}
      aria-checked={selected}
      disabled={disabled}
      onClick={onSelect}
      className={cx(
        'flex h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-left transition-colors outline-none disabled:opacity-40 lg:h-8.5',
        danger ? 'text-danger hover:bg-danger-wash focus-visible:bg-danger-wash' : 'hover:bg-hover focus-visible:bg-hover',
      )}
    >
      {Icon && <Icon className={cx('size-4', !danger && 'text-ink-3')} strokeWidth={1.8} />}
      <span className="flex-1 truncate">{children}</span>
      {selected && <Check className="size-4 text-accent" strokeWidth={2.2} />}
    </button>
  );
}

export const MenuDivider = () => <hr className="mx-1 my-1.5" />;
