import { useMemo } from 'react';
import type { Item } from '../types';
import { filterItems, readFilters, type Filters } from '../utils/filter';
import { useCatalogue } from './useCatalogue';
import { setParams, useLocation } from './useRouter';
import { useUI } from './useUI';

interface FilteredItems {
  filters: Filters;
  items: Item[];
  /** How many of the filters behind the mobile Filters button are on. */
  activeCount: number;
  toggleSection: (slug: string) => void;
}

/** The items the current page shows: URL filters plus the search box. */
export function useFilteredItems(): FilteredItems {
  const { path, params } = useLocation();
  const { query } = useUI();
  const { items } = useCatalogue();
  const filters = useMemo(() => readFilters(params), [params]);
  const visible = useMemo(() => filterItems(items, filters, query, path === '/favorites'), [items, filters, query, path]);

  return {
    filters,
    items: visible,
    activeCount: [filters.season, filters.status, filters.tag, filters.sort !== 'newest'].filter(Boolean).length,
    toggleSection: (slug) => {
      const next = filters.sections.includes(slug)
        ? filters.sections.filter((s) => s !== slug)
        : [...filters.sections, slug];
      setParams({ section: next.join(','), ...(next.length < 2 && { match: null }) }, { replace: true });
    },
  };
}

export const CLEAR_FILTERS = { section: null, match: null, season: null, status: null, tag: null, sort: null };
