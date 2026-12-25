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

/**
 * Remembers the last answer. Several parts of a page ask the same question in one render, so this
 * keeps the work to once and gives them all the same object.
 */
function rememberLast<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  let last: { args: A; result: R } | undefined;
  return (...args) => {
    if (!last || args.some((arg, i) => arg !== last!.args[i])) last = { args, result: fn(...args) };
    return last.result;
  };
}

export const readFilters = rememberLast((params: URLSearchParams): Filters => {
  return {
    sections: params.get('section')?.split(',').filter(Boolean) ?? [],
    match: params.get('match') === 'all' ? 'all' : 'any',
    season: oneOf(SEASONS, params.get('season')),
    status: oneOf(ITEM_STATUSES, params.get('status')),
    tag: params.get('tag'),
    sort: oneOf(ITEM_SORTS, params.get('sort')) ?? 'newest',
  };
});

/** What search looks through. Items are replaced, never changed, so each is only put together once. */
const searchTexts = new WeakMap<Item, string>();

function searchText(item: Item): string {
  const known = searchTexts.get(item);
  if (known !== undefined) return known;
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
  searchTexts.set(item, text);
  return text;
}

const toWords = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);
const hasWords = (item: Item, words: string[]) => !words.length || words.every((word) => searchText(item).includes(word));

/** Same rules as GET /api/v1/items: every search word must appear somewhere on the item. */
export const matchesSearch = (item: Item, query: string) => hasWords(item, toWords(query));

export const filterItems = rememberLast((items: Item[], f: Filters, query: string, favoritesOnly: boolean): Item[] => {
  const words = toWords(query);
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
        hasWords(item, words),
    )
    .sort(SORTERS[f.sort]);
});

const { compare: compareNames } = new Intl.Collator();
const byName = (a: Item, b: Item) => compareNames(a.title, b.title);
/** ISO dates sort as plain text. */
const compareDates = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Items without a weight go last in both directions. */
const byWeight = (direction: 1 | -1) => (a: Item, b: Item) => {
  if (a.weightGrams === null || b.weightGrams === null)
    return Number(a.weightGrams === null) - Number(b.weightGrams === null) || byName(a, b);
  return (a.weightGrams - b.weightGrams) * direction || byName(a, b);
};

const SORTERS: Record<ItemSort, (a: Item, b: Item) => number> = {
  newest: (a, b) => compareDates(b.createdAt, a.createdAt),
  oldest: (a, b) => compareDates(a.createdAt, b.createdAt),
  name: byName,
  weight_asc: byWeight(1),
  weight_desc: byWeight(-1),
  recently_updated: (a, b) => compareDates(b.updatedAt, a.updatedAt),
};
