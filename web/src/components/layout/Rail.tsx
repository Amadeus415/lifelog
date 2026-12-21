import { Heart, Layers, LayoutGrid, Moon, PanelLeft, Plus, Search, Settings2, Shapes, Sun, type LucideIcon } from 'lucide-react';
import type { MouseEvent, ReactNode } from 'react';
import { useCatalogue } from '../../hooks/useCatalogue';
import { usePreferences } from '../../hooks/usePreferences';
import { navigate, sectionPath, useLocation } from '../../hooks/useRouter';
import { useUI } from '../../hooks/useUI';
import { readFilters } from '../../utils/filter';
import { cx } from '../../utils/format';
import { sectionIcon } from '../../utils/sections';
import { GooglePhotosIcon } from '../google/GooglePhotosIcon';
import { BrandMark } from '../ui/Brand';
import { IconButton } from '../ui/Button';
import { Kbd } from './TopBar';

const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);
export const PALETTE_KEYS = isMac ? '⌘K' : 'Ctrl K';

/** Laptop navigation. */
export function Rail() {
  const { path, params } = useLocation();
  const { items, sections, kits } = useCatalogue();
  const { railCollapsed: collapsed, theme, unit, set, toggleTheme, toggleUnit } = usePreferences();
  const { openDialog } = useUI();

  const activeSections = path === '/' ? readFilters(params).sections : [];
  const current = items.filter((i) => i.status !== 'archived');

  return (
    <nav
      aria-label="Main"
      className={cx(
        'sticky top-0 hidden h-dvh shrink-0 flex-col overflow-hidden border-r bg-rail transition-[width] duration-250 ease-out lg:flex',
        collapsed ? 'w-[68px]' : 'w-[248px]',
      )}
    >
      <div className={cx('flex items-center pt-5 pb-4', collapsed ? 'flex-col gap-3' : 'pr-3 pl-5')}>
        <a href="/" onClick={follow('/')} aria-label="Lifelog, all items" className="flex items-center gap-2 rounded-lg">
          <BrandMark />
          {!collapsed && <span className="title text-2xl">Lifelog</span>}
        </a>
        <IconButton
          icon={PanelLeft}
          label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={() => set({ railCollapsed: !collapsed })}
          className={collapsed ? '' : 'ml-auto'}
        />
      </div>

      <div className="space-y-2 px-3">
        <button
          type="button"
          title="Add item (N)"
          aria-label="Add item"
          onClick={() => openDialog({ type: 'add' })}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-full bg-accent font-medium text-on-accent transition duration-150 hover:bg-accent-strong active:scale-[0.98]"
        >
          <Plus className="size-[1.1rem]" strokeWidth={2.2} />
          {!collapsed && 'Add item'}
        </button>
        <button
          type="button"
          title="Import from Google Photos"
          aria-label="Import from Google Photos"
          onClick={() => openDialog({ type: 'google-photos' })}
          className={cx(
            'flex h-10 w-full items-center gap-2.5 rounded-full border bg-card font-medium text-ink transition duration-150 hover:border-line-strong hover:bg-hover active:scale-[0.98]',
            collapsed ? 'justify-center' : 'px-3.5',
          )}
        >
          <GooglePhotosIcon className="size-4 shrink-0" />
          {!collapsed && <span className="truncate">Google Photos</span>}
        </button>
        <button
          type="button"
          title={`Search everything (${PALETTE_KEYS})`}
          aria-label="Search everything"
          onClick={() => openDialog({ type: 'palette' })}
          className={cx(
            'flex h-10 w-full items-center gap-2.5 rounded-full border bg-card text-ink-3 transition duration-150 hover:border-line-strong hover:text-ink',
            collapsed ? 'justify-center' : 'pr-2 pl-3.5',
          )}
        >
          <Search className="size-4" strokeWidth={1.9} />
          {!collapsed && (
            <>
              Quick search <Kbd className="ml-auto">{PALETTE_KEYS}</Kbd>
            </>
          )}
        </button>
      </div>

      <div className="mt-5 space-y-0.5 px-3">
        <RailLink to="/" icon={LayoutGrid} label="Catalogue" count={current.length} active={path === '/' && !activeSections.length} collapsed={collapsed} />
        <RailLink to="/outfits" icon={Layers} label="Outfits & Kits" count={kits.length} active={path.startsWith('/outfits')} collapsed={collapsed} />
        <RailLink to="/favorites" icon={Heart} label="Favorites" count={current.filter((i) => i.favorite).length} active={path === '/favorites'} collapsed={collapsed} />
      </div>

      <div className={cx('mt-5 flex items-center', collapsed ? 'mx-4 border-t pt-3' : 'pr-3 pl-6')}>
        {!collapsed && (
          <>
            <a href="/sections" onClick={follow('/sections')} title="Manage sections" className="rounded text-[0.8125rem] font-medium text-ink-3 hover:text-ink">
              Sections
            </a>
            <IconButton icon={Plus} label="New section" className="ml-auto size-8 lg:size-8" onClick={() => openDialog({ type: 'section-form' })} />
          </>
        )}
      </div>
      <div className="no-scrollbar mt-1 min-h-0 flex-1 space-y-0.5 overflow-y-auto px-3 pb-3">
        {sections.map((section) => (
          <RailLink
            key={section.id}
            to={sectionPath(section.slug)}
            icon={sectionIcon(section.icon)}
            color={section.color}
            label={section.name}
            count={section.itemCount}
            active={activeSections.includes(section.slug)}
            collapsed={collapsed}
          />
        ))}
        {collapsed && <RailLink to="/sections" icon={Shapes} label="Manage sections" active={path === '/sections'} collapsed />}
      </div>

      <div className={cx('flex items-center border-t p-3', collapsed ? 'flex-col gap-1' : 'gap-1')}>
        <IconButton icon={Settings2} label="Settings and backup" onClick={() => openDialog({ type: 'settings' })} />
        <IconButton icon={theme === 'dark' ? Sun : Moon} label={`Use ${theme === 'dark' ? 'light' : 'dark'} theme`} onClick={toggleTheme} />
        <button
          type="button"
          onClick={toggleUnit}
          title="Switch weight units"
          aria-label={`Weights in ${unit === 'g' ? 'grams' : 'ounces'}. Switch to ${unit === 'g' ? 'ounces' : 'grams'}`}
          className={cx('flex h-9 items-center rounded-full border bg-card p-0.5 text-xs font-medium', !collapsed && 'ml-auto')}
        >
          {(['g', 'oz'] as const)
            .filter((u) => !collapsed || u === unit)
            .map((u) => (
              <span key={u} className={cx('grid h-full min-w-8 place-items-center rounded-full px-2 transition', u === unit ? 'bg-wash text-accent-strong' : 'text-ink-3')}>
                {u}
              </span>
            ))}
        </button>
      </div>
    </nav>
  );
}

interface RailLinkProps {
  to: string;
  icon: LucideIcon;
  label: ReactNode & string;
  count?: number;
  color?: string;
  active: boolean;
  collapsed: boolean;
}

function RailLink({ to, icon: Icon, label, count, color, active, collapsed }: RailLinkProps) {
  return (
    <a
      href={to}
      onClick={follow(to)}
      title={collapsed ? label : undefined}
      aria-label={collapsed ? label : undefined}
      aria-current={active ? 'page' : undefined}
      className={cx(
        'group flex h-9 items-center gap-2.5 rounded-lg transition-colors duration-150',
        collapsed ? 'justify-center' : 'px-3',
        active ? 'bg-card font-medium shadow-[0_0_0_1px_var(--line)]' : 'text-ink-2 hover:bg-hover hover:text-ink',
      )}
    >
      <Icon
        className={cx('size-[1.05rem] shrink-0', color ? 'section-ink' : active && 'text-accent')}
        style={color ? { ['--section' as string]: color } : undefined}
        strokeWidth={1.8}
      />
      {!collapsed && (
        <>
          <span className="flex-1 truncate">{label}</span>
          {!!count && <span className="text-xs text-ink-3 tabular-nums">{count}</span>}
        </>
      )}
    </a>
  );
}

/** Real links, so cmd-click opens a new tab, but ordinary clicks stay in the app. */
export const follow = (to: string) => (event: MouseEvent) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  navigate(to);
};
