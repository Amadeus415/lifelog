import { Grid3x3, Heart, LayoutGrid, Lightbulb, ListChecks, Plus, SearchX, Shirt, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ask } from '../../hooks/useAi';
import { useCatalogue } from '../../hooks/useCatalogue';
import { CLEAR_FILTERS, useFilteredItems } from '../../hooks/useFilteredItems';
import { usePreferences } from '../../hooks/usePreferences';
import { navigate, sectionPath, setParams, useLocation } from '../../hooks/useRouter';
import { useUI } from '../../hooks/useUI';
import type { Item, SectionRef } from '../../types';
import { cx, joinNames, plural } from '../../utils/format';
import { TopBar } from '../layout/TopBar';
import { Button, IconButton } from '../ui/Button';
import { EmptyState, Segmented } from '../ui/Controls';
import { FilterBar, FilterMenus, MatchToggle } from './FilterBar';
import { ItemCard } from './ItemCard';
import { SampleNote } from './SampleNote';

const PAGE = 60;

export function CatalogueView() {
  const { path } = useLocation();
  const favorites = path === '/favorites';
  const { status, items: all, updateItem } = useCatalogue();
  const { filters, items, activeCount } = useFilteredItems();
  const { density, set, weight } = usePreferences();
  const { openDialog, openItem, selection, setSelection, toggleSelected, query, setQuery } = useUI();
  const wall = density === 'wall';
  const loading = status === 'loading';

  // Callbacks stay the same between renders so typing in search doesn't redraw every card.
  const shown = useRef(items);
  useEffect(() => {
    shown.current = items;
  });
  const onOpen = useCallback((id: string) => openItem(id, shown.current.map((i) => i.id)), [openItem]);
  const onFavorite = useCallback((item: Item) => void updateItem(item.id, { favorite: !item.favorite }), [updateItem]);
  const onSection = useCallback((section: SectionRef) => navigate(sectionPath(section.slug)), []);

  const { count, sentinel } = useIncremental();
  const filtered = filters.sections.length > 0 || activeCount > 0 || query !== '';
  const clear = () => {
    setQuery('');
    setParams(CLEAR_FILTERS, { replace: true });
  };

  const viewControls = (
    <>
      <Segmented
        label="Grid"
        value={density}
        onChange={(value) => set({ density: value })}
        options={[
          { value: 'editorial', label: 'Comfortable grid', icon: LayoutGrid, iconOnly: true },
          { value: 'wall', label: 'Photo wall', icon: Grid3x3, iconOnly: true },
        ]}
      />
      <Button
        icon={selection ? X : ListChecks}
        className="max-lg:hidden"
        onClick={() => setSelection(selection ? null : new Set())}
      >
        {selection ? 'Done' : 'Select'}
      </Button>
      <IconButton
        icon={selection ? X : ListChecks}
        label={selection ? 'Stop selecting' : 'Select items'}
        className="lg:hidden"
        onClick={() => setSelection(selection ? null : new Set())}
      />
    </>
  );

  return (
    <>
      <TopBar
        searchPlaceholder="Search clothes, gear, brands, tags"
        actions={
          <>
            <FilterMenus className="hidden xl:flex" />
            {viewControls}
          </>
        }
        onFilters={() => openDialog({ type: 'filters' })}
        filterCount={activeCount}
      >
        <FilterBar />
      </TopBar>

      <main className={cx('pb-32 lg:px-10 lg:pb-20', !wall && 'px-4')}>
        <div className={cx('flex items-end gap-4 pt-6 pb-5 lg:pt-9 lg:pb-7', wall && 'max-lg:px-4')}>
          <Heading favorites={favorites} onClear={filtered ? clear : undefined} />
          <div className="ml-auto flex shrink-0 items-center gap-1 lg:hidden">{viewControls}</div>
        </div>
        {filters.sections.length > 1 && (
          <div className={cx('-mt-1 pb-5 xl:hidden', wall && 'max-lg:px-4')}>
            <MatchToggle filters={filters} />
          </div>
        )}

        {loading ? (
          <Grid wall={wall}>
            {Array.from({ length: 10 }, (_, i) => (
              <div key={i}>
                <div className={cx('skeleton aspect-[3/4]', !wall && 'rounded-xl')} />
                {!wall && <div className="skeleton mt-3 h-4 w-3/4 rounded" />}
                {!wall && <div className="skeleton mt-2 h-3 w-1/2 rounded" />}
              </div>
            ))}
          </Grid>
        ) : items.length ? (
          <>
            <Grid wall={wall}>
              {items.slice(0, count).map((item) => (
                <ItemCard
                  key={item.id}
                  item={item}
                  wall={wall}
                  weight={item.weightGrams === null ? null : weight(item.weightGrams)}
                  selecting={selection !== null}
                  selected={selection?.has(item.id) ?? false}
                  onOpen={onOpen}
                  onSelect={toggleSelected}
                  onFavorite={onFavorite}
                  onSection={onSection}
                />
              ))}
            </Grid>
            {count < items.length && <div key={count} ref={sentinel} className="h-px" />}
          </>
        ) : !all.length ? (
          <EmptyState
            icon={Shirt}
            title="Start with a photo"
            action={
              <Button variant="primary" icon={Plus} onClick={() => openDialog({ type: 'add' })}>
                Add your first items
              </Button>
            }
          >
            Photograph something you own. Lifelog cleans up the photo, names it, tags it and files it for you.
          </EmptyState>
        ) : favorites && !filtered ? (
          <EmptyState icon={Heart} title="No favorites yet">
            Tap the heart on any photo to keep it here.
          </EmptyState>
        ) : (
          <EmptyState icon={SearchX} title="Nothing matches" action={<Button onClick={clear}>Clear filters</Button>}>
            {filters.match === 'all' && filters.sections.length > 1
              ? 'No item is in all of these sections. Match any to see everything in them.'
              : 'Try a different word, or remove a filter.'}
          </EmptyState>
        )}

        {!loading && <SampleNote />}
      </main>
    </>
  );
}

/** Reads the current filters back as a sentence: "Hiking and Hunting", 2 items, 320 g. */
function Heading({ favorites, onClear }: { favorites: boolean; onClear?: () => void }) {
  const { status, sections, itemsById } = useCatalogue();
  const { filters, items } = useFilteredItems();
  const { weight } = usePreferences();
  const { query } = useUI();

  const chosen = sections.filter((s) => filters.sections.includes(s.slug));
  const place = joinNames(chosen.map((s) => s.name), filters.match === 'all' ? 'and' : 'or');
  const title = query
    ? `“${query.trim()}”${place && ` in ${place}`}`
    : place || (favorites ? 'Favorites' : filters.status === 'archived' ? 'Archive' : 'Everything you own');

  const grams = items.reduce((sum, item) => sum + (item.weightGrams ?? 0), 0);
  const shared =
    filters.match === 'any' && chosen.length > 1
      ? items.filter((item) => chosen.every((s) => item.sections.some((ref) => ref.id === s.id))).length
      : 0;

  return (
    <div className="min-w-0">
      <h1 className="title text-[2rem] break-words lg:text-[2.75rem]">{title}</h1>
      <p className="mt-1.5 flex min-h-5 flex-wrap items-center gap-x-3 gap-y-1 text-ink-3 tabular-nums">
        {status === 'ready' && (
          <span>
            {plural(items.length, 'item')}
            {grams > 0 && `, ${weight(grams)}`}
          </span>
        )}
        {chosen.length === 1 && !query && chosen[0]!.description && <span className="max-lg:hidden">{chosen[0]!.description}</span>}
        {shared > 0 && (
          <button type="button" className="font-medium text-accent hover:underline" onClick={() => setParams({ match: 'all' }, { replace: true })}>
            {shared} in {chosen.length === 2 ? 'both' : `all ${chosen.length}`}
          </button>
        )}
        {filters.tag && (
          <button
            type="button"
            onClick={() => setParams({ tag: null }, { replace: true })}
            aria-label={`Remove tag filter ${filters.tag}`}
            className="inline-flex h-6 items-center gap-1 rounded-full bg-wash pr-1.5 pl-2.5 text-xs font-medium text-accent-strong"
          >
            {filters.tag} <X className="size-3" />
          </button>
        )}
        {chosen.length === 1 && !query && (
          <button
            type="button"
            className="inline-flex items-center gap-1.5 font-medium text-accent hover:underline"
            onClick={() => {
              void ask(`What am I missing for ${chosen[0]!.name}?`, itemsById);
              navigate('/ask');
            }}
          >
            <Lightbulb className="size-3.5" strokeWidth={2} /> What am I missing?
          </button>
        )}
        {onClear && (
          <button type="button" onClick={onClear} className="font-medium text-ink-2 hover:text-ink hover:underline">
            Clear
          </button>
        )}
      </p>
    </div>
  );
}

const Grid = ({ wall, children }: { wall: boolean; children: ReactNode }) => (
  <div
    className={cx(
      'grid',
      wall
        ? 'grid-cols-3 gap-0.5 lg:grid-cols-5 lg:gap-1 lg:overflow-hidden lg:rounded-xl'
        : 'grid-cols-2 gap-x-3 gap-y-7 sm:grid-cols-3 lg:grid-cols-[repeat(auto-fill,minmax(212px,1fr))] lg:gap-x-6 lg:gap-y-10',
    )}
  >
    {children}
  </div>
);

/** Draws a long catalogue in pages as you scroll. */
function useIncremental() {
  const [count, setCount] = useState(PAGE);
  const sentinel = useCallback((element: HTMLElement | null) => {
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => entry?.isIntersecting && setCount((c) => c + PAGE), {
      rootMargin: '1200px',
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { count, sentinel };
}
