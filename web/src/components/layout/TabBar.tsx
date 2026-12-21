import { Ellipsis, Layers, LayoutGrid, Plus, Shapes, type LucideIcon } from 'lucide-react';
import { useLocation } from '../../hooks/useRouter';
import { useUI } from '../../hooks/useUI';
import { cx } from '../../utils/format';
import { follow } from './Rail';

/** Phone navigation. The middle button goes straight to the camera or photo library. */
export function TabBar({ onAdd }: { onAdd: () => void }) {
  const { path } = useLocation();
  const { openDialog } = useUI();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 items-center border-t bg-canvas/80 px-1 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] backdrop-blur-2xl lg:hidden"
    >
      <Tab to="/" icon={LayoutGrid} label="Catalogue" active={path === '/'} />
      <Tab to="/sections" icon={Shapes} label="Sections" active={path === '/sections'} />
      <button
        type="button"
        aria-label="Add item"
        onClick={onAdd}
        className="mx-auto -mt-5 grid size-14 place-items-center rounded-full bg-accent text-on-accent shadow-[0_6px_18px_-4px_var(--accent)] ring-4 ring-canvas transition duration-150 active:scale-90"
      >
        <Plus className="size-7" strokeWidth={2} />
      </button>
      <Tab to="/outfits" icon={Layers} label="Outfits" active={path.startsWith('/outfits')} />
      <button type="button" onClick={() => openDialog({ type: 'settings' })} className={tabClass(path === '/favorites')}>
        <Ellipsis className="size-[1.35rem]" strokeWidth={1.7} />
        More
      </button>
    </nav>
  );
}

const tabClass = (active: boolean) =>
  cx(
    'flex h-13 flex-col items-center justify-center gap-0.5 rounded-xl text-[0.6875rem] font-medium transition active:scale-95',
    active ? 'text-accent' : 'text-ink-3',
  );

function Tab({ to, icon: Icon, label, active }: { to: string; icon: LucideIcon; label: string; active: boolean }) {
  return (
    <a
      href={to}
      aria-current={active ? 'page' : undefined}
      className={tabClass(active)}
      onClick={(event) => {
        // Tapping the current tab returns to the top.
        if (active) window.scrollTo({ top: 0, behavior: 'smooth' });
        follow(to)(event);
      }}
    >
      <Icon className="size-[1.35rem]" strokeWidth={active ? 2.1 : 1.7} />
      {label}
    </a>
  );
}
