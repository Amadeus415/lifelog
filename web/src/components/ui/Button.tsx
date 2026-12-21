import { LoaderCircle, type LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes, Ref } from 'react';
import { cx } from '../../utils/format';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  icon?: LucideIcon;
  busy?: boolean;
}

const VARIANTS = {
  primary: 'bg-accent text-on-accent hover:bg-accent-strong',
  secondary: 'border border-line-strong bg-card hover:bg-hover',
  ghost: 'text-ink-2 hover:bg-hover hover:text-ink',
  danger: 'bg-danger text-canvas hover:opacity-90',
};

export function Button({ variant = 'secondary', icon: Icon, busy, className, children, disabled, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled || busy}
      className={cx(
        'inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full px-4 font-medium whitespace-nowrap transition duration-150 active:scale-[0.97] disabled:opacity-45 disabled:active:scale-100 lg:h-9',
        VARIANTS[variant],
        className,
      )}
      {...rest}
    >
      {busy ? <LoaderCircle className="size-4 animate-spin" /> : Icon && <Icon className="size-4" strokeWidth={1.9} />}
      {children}
    </button>
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon;
  label: string;
  /** For controls that sit on top of a photo. */
  glass?: boolean;
  active?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function IconButton({ icon: Icon, label, glass, active, className, ...rest }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        'grid size-10 shrink-0 place-items-center rounded-full transition duration-150 active:scale-90 disabled:pointer-events-none disabled:opacity-35 lg:size-9',
        glass
          ? 'bg-white/80 text-[#13343b] shadow-sm backdrop-blur-md hover:bg-white dark:bg-black/55 dark:text-white dark:hover:bg-black/75'
          : active
            ? 'bg-wash text-accent-strong'
            : 'text-ink-2 hover:bg-hover hover:text-ink',
        className,
      )}
      {...rest}
    >
      <Icon className="size-[1.15rem]" strokeWidth={1.8} />
    </button>
  );
}
