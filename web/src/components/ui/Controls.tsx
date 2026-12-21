import { ChevronDown, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx } from '../../utils/format';

interface Option<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
  /** Show only the icon; the label becomes its name. */
  iconOnly?: boolean;
}

/** A small set of exclusive views, such as Any | All. */
export function Segmented<T extends string>({
  label, options, value, onChange, className,
}: { label: string; options: Array<Option<T>>; value: T; onChange: (value: T) => void; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={cx('inline-flex shrink-0 rounded-full border bg-rail p-0.5', className)}>
      {options.map(({ value: option, label: name, icon: Icon, iconOnly }) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={option === value}
          aria-label={iconOnly ? name : undefined}
          title={iconOnly ? name : undefined}
          onClick={() => onChange(option)}
          className={cx(
            'inline-flex h-8.5 flex-1 items-center justify-center gap-1.5 rounded-full px-3 font-medium whitespace-nowrap transition duration-150 lg:h-7.5',
            option === value ? 'bg-card text-ink shadow-[0_1px_3px_#13343b26] dark:bg-line-strong' : 'text-ink-3 hover:text-ink',
          )}
        >
          {Icon && <Icon className="size-4" strokeWidth={1.8} />}
          {!iconOnly && name}
        </button>
      ))}
    </div>
  );
}

/** A single choice from a handful of options, all visible. */
export function ChoicePills<T extends string>({
  label, options, value, onChange,
}: { label: string; options: ReadonlyArray<{ value: T; label: string }>; value: T; onChange: (value: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          onClick={() => onChange(option.value)}
          className={pillClass(option.value === value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export const pillClass = (on: boolean) =>
  cx(
    'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 font-medium whitespace-nowrap transition duration-150 active:scale-[0.96] lg:h-8',
    on
      ? 'border-accent/45 bg-wash text-accent-strong'
      : 'border-line bg-card text-ink-2 hover:border-line-strong hover:text-ink',
  );

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="mb-1.5 flex items-baseline justify-between text-[0.8125rem] font-medium text-ink-2">
        {label}
        {hint && <span className="font-normal text-ink-3">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

/** Same as Field, for groups of controls where a <label> would be wrong. */
export function FieldGroup({ label, action, children }: { label: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <div className="mb-2 flex min-h-5 items-center justify-between text-[0.8125rem] font-medium text-ink-2">
        {label}
        {action}
      </div>
      {children}
    </div>
  );
}

/** A labelled part of a form that stays folded until wanted. */
export function Disclosure({
  label, hint, open, onToggle, children,
}: { label: string; hint: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex h-9 items-center gap-1.5 rounded font-medium text-ink-2 hover:text-ink"
      >
        <ChevronDown className={cx('size-4 transition-transform duration-200', !open && '-rotate-90')} />
        {label}
        {!open && <span className="font-normal text-ink-3">{hint}</span>}
      </button>
      {open && <div className="mt-3 space-y-4">{children}</div>}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center px-6 py-20 text-center">
      <Icon className="mb-5 size-8 text-accent" strokeWidth={1.4} />
      <h2 className="title mb-2 text-2xl">{title}</h2>
      {children && <p className="text-pretty text-ink-2">{children}</p>}
      {action && <div className="mt-6 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
