import { Heart, Layers, Lightbulb, Moon, PersonStanding, Plus, Scale, Search, Settings2, Shapes, Sun, UserRound, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useCatalogue } from '../hooks/useCatalogue';
import { usePreferences } from '../hooks/usePreferences';
import { kitPath, navigate, sectionPath } from '../hooks/useRouter';
import { useUI } from '../hooks/useUI';
import { matchesSearch } from '../utils/filter';
import { cx, plural } from '../utils/format';
import { GooglePhotosIcon } from './google/GooglePhotosIcon';
import { KitMosaic } from './kits/KitMosaic';
import { Kbd } from './layout/TopBar';
import { SectionIcon } from './sections/SectionPills';
import { Dialog, useCloseDialog } from './ui/Dialog';
import { ItemThumb } from './ui/Photo';

interface Result {
  id: string;
  label: string;
  detail?: string;
  visual: ReactNode;
  run: () => void;
}

export function CommandPalette({ onClose }: { onClose: () => void }) {
  return (
    <Dialog variant="top" label="Quick search" onClose={onClose} className="lg:w-[640px]">
      <Body />
    </Dialog>
  );
}

function Body() {
  const close = useCloseDialog();
  const { items, sections, kits } = useCatalogue();
  const { theme, unit, toggleTheme, toggleUnit, weight } = usePreferences();
  const { openDialog, openItem } = useUI();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);

  const groups = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const matches = (text: string) => words.every((w) => text.toLowerCase().includes(w));
    const searching = words.length > 0;

    const action = (id: string, label: string, Icon: LucideIcon, run: () => void): Result => ({
      id, label, run, visual: <Icon className="size-[1.1rem] text-ink-2" strokeWidth={1.8} />,
    });
    const actions = [
      action('add', 'Add items', Plus, () => openDialog({ type: 'add' })),
      action('add-fit', 'Add a fit', PersonStanding, () => openDialog({ type: 'add-fit' })),
      action('google-photos', 'Import from Google Photos', GooglePhotosIcon, () => openDialog({ type: 'google-photos' })),
      action('new-kit', 'New outfit or kit', Layers, () => openDialog({ type: 'kit-form' })),
      action('new-section', 'New section', Shapes, () => openDialog({ type: 'section-form' })),
      action('ask', 'Ask what you’re missing', Lightbulb, () => navigate('/ask')),
      action('fits', 'Go to fits', PersonStanding, () => navigate('/fits')),
      action('about', 'About you: sizes and style', UserRound, () => openDialog({ type: 'about' })),
      action('favorites', 'Go to favorites', Heart, () => navigate('/favorites')),
      action('theme', `Toggle theme to ${theme === 'dark' ? 'light' : 'dark'}`, theme === 'dark' ? Sun : Moon, toggleTheme),
      action('unit', `Switch weights to ${unit === 'g' ? 'ounces and pounds (oz)' : 'grams (g)'}`, Scale, toggleUnit),
      action('settings', 'Settings and backup', Settings2, () => openDialog({ type: 'settings' })),
    ].filter((a) => matches(a.label));

    const found: Array<{ name: string; results: Result[] }> = [
      {
        name: searching ? 'Items' : 'Recently added',
        results: items
          .filter((item) => (searching ? matchesSearch(item, query) : item.status !== 'archived'))
          // Matches in the name come before matches in the notes.
          .sort((a, b) => Number(matches(b.title)) - Number(matches(a.title)) || b.createdAt.localeCompare(a.createdAt))
          .slice(0, searching ? 8 : 4)
          .map((item) => ({
            id: item.id,
            label: item.title,
            detail: [item.brand, item.weightGrams !== null && weight(item.weightGrams)].filter(Boolean).join(', '),
            visual: <ItemThumb item={item} className="h-11 w-8.5 rounded-md" />,
            run: () => openItem(item.id),
          })),
      },
      {
        name: 'Outfits and kits',
        results: kits
          .filter((k) => searching && matches(`${k.name} ${k.occasion} ${k.section?.name ?? ''}`))
          .slice(0, 5)
          .map((kit) => ({
            id: kit.id,
            label: kit.name,
            detail: plural(kit.itemCount, 'item'),
            visual: <KitMosaic photos={kit.previewPhotos} className="h-11 w-8.5 rounded-md !gap-px" />,
            run: () => navigate(kitPath(kit.id)),
          })),
      },
      {
        name: 'Sections',
        results: sections
          .filter((s) => searching && matches(s.name))
          .map((section) => ({
            id: section.id,
            label: section.name,
            detail: plural(section.itemCount, 'item'),
            visual: <SectionIcon section={section} className="size-[1.1rem]" />,
            run: () => navigate(sectionPath(section.slug)),
          })),
      },
    ];
    const act = { name: 'Actions', results: actions };
    return (searching ? [...found, act] : [act, ...found]).filter((g) => g.results.length);
  }, [query, items, sections, kits, theme, unit, weight, toggleTheme, toggleUnit, openDialog, openItem]);

  const flat = groups.flatMap((g) => g.results);
  const current = flat[Math.min(active, flat.length - 1)];

  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [current?.id]);

  const choose = (result: Result) => {
    close();
    result.run();
  };

  return (
    <>
      <div className="flex shrink-0 items-center gap-3 border-b pr-3 pl-5">
        <Search className="size-[1.15rem] shrink-0 text-ink-3" strokeWidth={1.9} />
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls="palette-results"
          aria-activedescendant={current && `palette-${current.id}`}
          aria-label="Search everything"
          placeholder="Search items, sections, outfits, actions"
          className="h-14 min-w-0 flex-1 bg-transparent text-base"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              const by = e.key === 'ArrowDown' ? 1 : -1;
              setActive((i) => (Math.min(i, flat.length - 1) + by + flat.length) % (flat.length || 1));
            } else if (e.key === 'Enter' && current) {
              e.preventDefault();
              choose(current);
            }
          }}
        />
        <button type="button" onClick={close} className="h-10 px-2 font-medium text-ink-2 lg:hidden">
          Cancel
        </button>
        <Kbd className="max-lg:hidden">esc</Kbd>
      </div>
      <div ref={list} id="palette-results" role="listbox" aria-label="Results" className="pb-safe min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
        {groups.map((group) => (
          <div key={group.name} role="group" aria-label={group.name} className="pb-2">
            <div className="px-3 pt-2 pb-1.5 text-xs font-medium text-ink-3">{group.name}</div>
            {group.results.map((result) => {
              const on = result === current;
              return (
                <div
                  key={result.id}
                  id={`palette-${result.id}`}
                  role="option"
                  aria-selected={on}
                  onClick={() => choose(result)}
                  onMouseMove={() => !on && setActive(flat.indexOf(result))}
                  className={cx('flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 py-1.5', on && 'bg-hover')}
                >
                  <span className="grid w-8.5 shrink-0 place-items-center">{result.visual}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{result.label}</span>
                  {result.detail && <span className="shrink-0 text-[0.8125rem] text-ink-3 tabular-nums">{result.detail}</span>}
                </div>
              );
            })}
          </div>
        ))}
        {!flat.length && <p className="py-14 text-center text-ink-3">Nothing matches “{query}”.</p>}
      </div>
    </>
  );
}
