import { ITEM_SORTS, ITEM_STATUSES, SEASONS } from '../types';
import type { Item, ItemSort, ItemStatus, Season } from '../types';

export interface Filters {
  /** Section slugs. */
  sections: string[];
  match: 'any' | 'all';
  season: Season | null;
  /** null hides archived items. */
  status: ItemStatus | null;
  tag: string | null;
  sort: ItemSort;
}

const oneOf = <T extends string>(options: readonly T[], value: string | null) =>
  options.includes(value as T) ? (value as T) : null;

export function readFilters(params: URLSearchParams): Filters {
  return {
    sections: params.get('section')?.split(',').filter(Boolean) ?? [],
    match: params.get('match') === 'all' ? 'all' : 'any',
    season: oneOf(SEASONS, params.get('season')),
    status: oneOf(ITEM_STATUSES, params.get('status')),
    tag: params.get('tag'),
    sort: oneOf(ITEM_SORTS, params.get('sort')) ?? 'newest',
  };
}

/** Same rules as GET /api/v1/items: every search word must appear somewhere on the item. */
export function matchesSearch(item: Item, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = [
    item.title,
    item.brand,
    item.notes,
    item.color,
    item.size,
    item.season,
    item.status,
    ...item.tags,
    ...item.sections.map((s) => s.name),
    ...item.kits.map((k) => `${k.name} ${k.occasion}`),
  ]
    .join(' ')
    .toLowerCase();
  return words.every((word) => text.includes(word));
}

export function filterItems(items: Item[], f: Filters, query: string, favoritesOnly: boolean): Item[] {
  const inSections = (item: Item) => {
    const has = (slug: string) => item.sections.some((s) => s.slug === slug);
    return f.match === 'all' ? f.sections.every(has) : !f.sections.length || f.sections.some(has);
  };
  return items
    .filter(
      (item) =>
        (f.status ? item.status === f.status : item.status !== 'archived') &&
        (!favoritesOnly || item.favorite) &&
        (!f.season || item.season === f.season) &&
        (!f.tag || item.tags.includes(f.tag)) &&
        inSections(item) &&
        matchesSearch(item, query),
    )
    .sort(SORTERS[f.sort]);
}

const byName = (a: Item, b: Item) => a.title.localeCompare(b.title);

/** Items without a weight go last in both directions. */
const byWeight = (direction: 1 | -1) => (a: Item, b: Item) => {
  if (a.weightGrams === null || b.weightGrams === null)
    return Number(a.weightGrams === null) - Number(b.weightGrams === null) || byName(a, b);
  return (a.weightGrams - b.weightGrams) * direction || byName(a, b);
};

const SORTERS: Record<ItemSort, (a: Item, b: Item) => number> = {
  newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
  oldest: (a, b) => a.createdAt.localeCompare(b.createdAt),
  name: byName,
  weight_asc: byWeight(1),
  weight_desc: byWeight(-1),
  recently_updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
};
