import type { ItemSort, ItemStatus, Season } from '../types';

export type WeightUnit = 'g' | 'oz';

const GRAMS_PER_OZ = 28.349523125;
const GRAMS_PER_LB = GRAMS_PER_OZ * 16;

const round = (n: number, places: number) => Number(n.toFixed(places)).toString();

/** 185 g, 1.44 kg, 6.5 oz, 3 lb 2.8 oz */
export function formatWeight(grams: number, unit: WeightUnit): string {
  if (unit === 'g') return grams < 1000 ? `${round(grams, grams < 10 ? 1 : 0)} g` : `${round(grams / 1000, 2)} kg`;
  const ounces = Number((grams / GRAMS_PER_OZ).toFixed(1));
  if (ounces < 16) return `${ounces} oz`;
  const pounds = Math.floor(ounces / 16);
  const rest = round(ounces - pounds * 16, 1);
  return rest === '0' ? `${pounds} lb` : `${pounds} lb ${rest} oz`;
}

/** Weight as a bare number in the given unit, for an input. */
export function weightInputValue(grams: number | null, unit: WeightUnit): string {
  if (grams === null) return '';
  return unit === 'g' ? round(grams, 1) : round(grams / GRAMS_PER_OZ, 1);
}

/** Reads "6.5" in the current unit, or a value with its own units such as "1.2kg" or "2 lb 3 oz". */
export function parseWeight(text: string, unit: WeightUnit): number | null {
  const value = text.trim().toLowerCase().replace(/,/g, '.');
  if (!value) return null;
  const toGrams = (n: number, u: string) =>
    u === 'kg' ? n * 1000 : u.startsWith('lb') ? n * GRAMS_PER_LB : u === 'oz' ? n * GRAMS_PER_OZ : n;
  if (/^\d*\.?\d+$/.test(value)) return Number(toGrams(Number(value), unit).toFixed(1));
  const parts = [...value.matchAll(/(\d*\.?\d+)\s*(kg|g|lbs?|oz)/g)];
  if (!parts.length) return null;
  return Number(parts.reduce((sum, [, n, u]) => sum + toGrams(Number(n), u!), 0).toFixed(1));
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export function joinNames(names: string[], word: 'and' | 'or'): string {
  if (names.length < 2) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} ${word} ${names.at(-1)}`;
}

/** "sun-hoodie_olive.jpg" becomes "Sun hoodie olive". Camera names like IMG_2041 give nothing useful. */
export function titleFromFilename(name: string): string {
  const base = name.replace(/\.[^.]+$/, '');
  if (/^(img|dsc[nf]?|pxl|mvimg|photo|image|screenshot|whatsapp|fullsizerender)?[\s_\-.\d()]*(at|am|pm|copy|edited)?[\s_\-.\d()]*$/i.test(base)) return '';
  if (/^[0-9a-f-]{16,}$/i.test(base)) return '';
  const words = base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

/** A calendar day such as 2026-01-02, whatever the time zone. */
export const formatDay = (day: string) => formatDate(`${day}T00:00`);
export const toDay = (time: number) => new Date(time).toLocaleDateString('en-CA');

export const SEASON_LABELS: Record<Season, string> = {
  'all-season': 'All-season',
  spring: 'Spring',
  summer: 'Summer',
  fall: 'Fall',
  winter: 'Winter',
};

export const STATUS_LABELS: Record<ItemStatus, string> = {
  active: 'Active',
  laundry: 'In laundry',
  packed: 'Packed',
  lent: 'Lent',
  archived: 'Archived',
};

export const SORT_LABELS: Record<ItemSort, string> = {
  newest: 'Newest first',
  oldest: 'Oldest first',
  name: 'Name',
  weight_asc: 'Lightest first',
  weight_desc: 'Heaviest first',
  recently_updated: 'Recently edited',
};

export const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ');
