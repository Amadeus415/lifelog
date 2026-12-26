import { Ellipsis, Moon, Search, SlidersHorizontal, Sun, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { usePreferences } from '../../hooks/usePreferences';
import { useUI } from '../../hooks/useUI';
import { cx } from '../../utils/format';
import { BrandMark } from '../ui/Brand';
import { IconButton } from '../ui/Button';
import { OfflineNote } from './OfflineNote';

interface TopBarProps {
  searchPlaceholder?: string;
  /** Right side, desktop only. */
  actions?: ReactNode;
  onFilters?: () => void;
  filterCount?: number;
  /** A second row under the bar. */
  children?: ReactNode;
}

export function TopBar({ searchPlaceholder, actions, onFilters, filterCount = 0, children }: TopBarProps) {
  const { query, setQuery, openDialog } = useUI();
  const { theme, toggleTheme } = usePreferences();
  const [searching, setSearching] = useState(false);
  const showSearch = searching || query !== '';

  return (
    <div className="pt-safe sticky top-0 z-20 border-b bg-canvas/85 backdrop-blur-xl">
      <OfflineNote />
      {/* Phone */}
      <div className="flex h-14 items-center gap-1 pr-2 pl-4 lg:hidden">
        {searchPlaceholder && showSearch ? (
          <SearchField
            autoFocus
            placeholder={searchPlaceholder}
            onExit={() => {
              setQuery('');
              setSearching(false);
            }}
          />
        ) : (
          <>
            <BrandMark />
            <span className="title mr-auto ml-1.5 text-[1.4rem]">Lifelog</span>
            {searchPlaceholder && <IconButton icon={Search} label="Search" onClick={() => setSearching(true)} />}
            {onFilters && (
              <span className="relative">
                <IconButton icon={SlidersHorizontal} label="Filters" onClick={onFilters} />
                {filterCount > 0 && (
                  <span className="pointer-events-none absolute top-1 right-1 grid size-4 place-items-center rounded-full bg-accent text-[0.625rem] font-semibold text-on-accent">
                    {filterCount}
                  </span>
                )}
              </span>
            )}
            <IconButton icon={theme === 'dark' ? Sun : Moon} label={`Use ${theme === 'dark' ? 'light' : 'dark'} theme`} onClick={toggleTheme} />
            <IconButton icon={Ellipsis} label="More" onClick={() => openDialog({ type: 'settings' })} />
          </>
        )}
      </div>

      {/* Laptop */}
      {(searchPlaceholder || actions) && (
        <div className="hidden items-center gap-4 px-10 pt-5 pb-3 lg:flex">
          <div className="flex max-w-2xl flex-1">{searchPlaceholder && <SearchField shortcut placeholder={searchPlaceholder} />}</div>
          <div className="ml-auto flex items-center gap-2">{actions}</div>
        </div>
      )}
      {children}
    </div>
  );
}

function SearchField({ placeholder, autoFocus, shortcut, onExit }: { placeholder: string; autoFocus?: boolean; shortcut?: boolean; onExit?: () => void }) {
  const { query, setQuery } = useUI();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!shortcut) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const typing = (event.target as HTMLElement).closest('input, textarea, [role=dialog]');
      if (event.key !== '/' || typing || event.metaKey || event.ctrlKey) return;
      event.preventDefault();
      input.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [shortcut]);

  return (
    <div
      className={cx(
        'group flex h-10 flex-1 items-center gap-2.5 rounded-full border bg-card pr-1.5 pl-4 transition duration-200 lg:h-12 lg:shadow-lift',
        'focus-within:border-accent/60 focus-within:ring-4 focus-within:ring-accent/10 hover:border-line-strong',
      )}
    >
      <Search className="size-[1.1rem] shrink-0 text-ink-3 transition-colors group-focus-within:text-accent" strokeWidth={1.9} />
      <input
        ref={input}
        type="text"
        role="searchbox"
        inputMode="search"
        enterKeyHint="search"
        autoFocus={autoFocus}
        value={query}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            setQuery('');
            onExit?.();
            e.currentTarget.blur();
          }
        }}
        className="min-w-0 flex-1 bg-transparent lg:text-[0.9375rem]"
      />
      {(query || onExit) && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            setQuery('');
            if (onExit) onExit();
            else input.current?.focus();
          }}
          className="grid size-8 place-items-center rounded-full text-ink-3 hover:bg-hover hover:text-ink"
        >
          <X className="size-4" />
        </button>
      )}
      {shortcut && !query && <Kbd className="mr-2 group-focus-within:hidden">/</Kbd>}
    </div>
  );
}

export const Kbd = ({ children, className }: { children: ReactNode; className?: string }) => (
  <kbd className={cx('rounded-md border bg-canvas px-1.5 py-0.5 font-sans text-xs text-ink-3', className)}>{children}</kbd>
);
