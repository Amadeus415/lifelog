import { ChevronDown } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useCatalogue } from '../../hooks/useCatalogue';
import { useFilteredItems } from '../../hooks/useFilteredItems';
import { setParams } from '../../hooks/useRouter';
import { ITEM_SORTS, ITEM_STATUSES, SEASONS } from '../../types';
import type { Filters } from '../../utils/filter';
import { cx, SEASON_LABELS, SORT_LABELS, STATUS_LABELS } from '../../utils/format';
import { SectionIcon } from '../sections/SectionPills';
import { pillClass, Segmented } from '../ui/Controls';
import { Menu, MenuItem } from '../ui/Menu';

export const SEASON_OPTIONS = SEASONS.map((value) => ({ value, label: SEASON_LABELS[value] }));
export const STATUS_OPTIONS = ITEM_STATUSES.map((value) => ({ value, label: STATUS_LABELS[value] }));
export const SORT_OPTIONS = ITEM_SORTS.map((value) => ({ value, label: SORT_LABELS[value] }));

/** Section chips, plus the match toggle once two are on. */
export function FilterBar() {
  const { filters } = useFilteredItems();
  return (
    <div className="flex items-center gap-3 pb-2.5 lg:px-10 lg:pb-3">
      <SectionChips />
      {filters.sections.length > 1 && (
        <div className="hidden xl:block">
          <MatchToggle filters={filters} />
        </div>
      )}
      <FilterMenus className="hidden lg:flex xl:hidden" />
    </div>
  );
}

/** Season, status and sort on a laptop. Phones use the filter sheet. */
export function FilterMenus({ className }: { className: string }) {
  const { filters } = useFilteredItems();
  return (
    <div className={cx('items-center gap-1.5', className)}>
      <FilterMenu label="Season" anyLabel="Any season" param="season" value={filters.season} options={SEASON_OPTIONS} />
      <FilterMenu label="Status" anyLabel="Any but archived" param="status" value={filters.status} options={STATUS_OPTIONS} />
      <Menu
        width={184}
        trigger={(props) => (
          <button type="button" {...props} className={cx(pillClass(false), '!border-transparent !bg-transparent hover:!bg-hover')}>
            {SORT_LABELS[filters.sort]} <ChevronDown className="size-3.5" />
          </button>
        )}
      >
        {SORT_OPTIONS.map(({ value, label }) => (
          <MenuItem key={value} selected={value === filters.sort} onSelect={() => setParams({ sort: value === 'newest' ? null : value }, { replace: true })}>
            {label}
          </MenuItem>
        ))}
      </Menu>
    </div>
  );
}

export const MatchToggle = ({ filters }: { filters: Filters }) => (
  <Segmented
    label="Match sections"
    value={filters.match}
    onChange={(match) => setParams({ match: match === 'all' ? 'all' : null }, { replace: true })}
    options={[
      { value: 'any', label: 'Match any' },
      { value: 'all', label: 'Match all' },
    ]}
  />
);

function SectionChips() {
  const { sections } = useCatalogue();
  const { filters, items, toggleSection } = useFilteredItems();
  const strip = useRef<HTMLDivElement>(null);
  const first = filters.sections[0];

  // Arriving from the sidebar, the chosen chip may be off to the side.
  useEffect(() => {
    const el = strip.current;
    const chip = el?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (!el || !chip) return;
    const start = chip.offsetLeft - el.offsetLeft;
    if (start < el.scrollLeft || start + chip.offsetWidth > el.scrollLeft + el.clientWidth - 32) el.scrollTo({ left: start - 40, behavior: 'smooth' });
  }, [first]);

  const narrowing = filters.match === 'all' && filters.sections.length > 1;

  return (
    <div
      ref={strip}
      role="group"
      aria-label="Filter by section"
      className="no-scrollbar flex min-w-0 flex-1 gap-1.5 overflow-x-auto px-4 py-0.5 [mask-image:linear-gradient(90deg,transparent,#000_1rem,#000_calc(100%-1.75rem),transparent)] lg:-ml-4"
    >
      <button type="button" aria-pressed={!filters.sections.length} onClick={() => setParams({ section: null, match: null }, { replace: true })} className={pillClass(!filters.sections.length)}>
        All
      </button>
      {sections.map((section) => {
        const on = filters.sections.includes(section.slug);
        // While matching all, count what adding this section would leave.
        const count = narrowing ? items.filter((i) => i.sections.some((s) => s.id === section.id)).length : section.itemCount;
        return (
          <button
            key={section.id}
            type="button"
            aria-pressed={on}
            onClick={() => toggleSection(section.slug)}
            className={cx(pillClass(on), !count && !on && 'opacity-50')}
          >
            <SectionIcon section={section} />
            {section.name}
            <span className="text-xs font-normal tabular-nums opacity-65">{count}</span>
          </button>
        );
      })}
    </div>
  );
}

function FilterMenu<T extends string>({
  label, anyLabel, param, value, options,
}: { label: string; anyLabel: string; param: string; value: T | null; options: Array<{ value: T; label: string }> }) {
  const choose = (next: T | null) => setParams({ [param]: next }, { replace: true });
  return (
    <Menu
      width={184}
      trigger={(props) => (
        <button type="button" {...props} className={pillClass(value !== null)}>
          {options.find((o) => o.value === value)?.label ?? label} <ChevronDown className="size-3.5" />
        </button>
      )}
    >
      <MenuItem selected={value === null} onSelect={() => choose(null)}>
        {anyLabel}
      </MenuItem>
      {options.map((option) => (
        <MenuItem key={option.value} selected={option.value === value} onSelect={() => choose(option.value)}>
          {option.label}
        </MenuItem>
      ))}
    </Menu>
  );
}
