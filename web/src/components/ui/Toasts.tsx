import { AlertCircle, Check, X } from 'lucide-react';
import { useUI } from '../../hooks/useUI';
import { cx } from '../../utils/format';

export function Toasts() {
  const { toasts, dismissToast, selection } = useUI();
  return (
    <div
      role="status"
      aria-live="polite"
      className={cx(
        'pointer-events-none fixed inset-x-4 z-[80] flex flex-col items-center gap-2 transition-[bottom] lg:left-auto lg:right-6 lg:items-end duration-200',
        selection ? 'bottom-[calc(env(safe-area-inset-bottom)+8.5rem)] lg:bottom-6' : 'bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] lg:bottom-6',
      )}
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex min-h-11 max-w-md animate-[toast-in_0.25s_var(--ease-out)] items-center gap-2.5 rounded-2xl bg-[#13343b] py-1.5 pr-1.5 pl-4 text-[#fcfaf6] shadow-float dark:border dark:border-line-strong dark:bg-[#2e3131]"
        >
          {t.tone === 'error' ? (
            <AlertCircle className="size-4 shrink-0 text-[#f0a08f]" />
          ) : (
            <Check className="size-4 shrink-0 text-[#5fd0dd]" strokeWidth={2.4} />
          )}
          <span className="py-1">{t.message}</span>
          {t.action && (
            <button
              type="button"
              className="ml-1 h-8 rounded-full px-3 font-medium text-[#7edbe6] hover:bg-white/10"
              onClick={() => {
                t.action!.onClick();
                dismissToast(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => dismissToast(t.id)}
            className="grid size-8 shrink-0 place-items-center rounded-full text-white/60 hover:bg-white/10 hover:text-white"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
