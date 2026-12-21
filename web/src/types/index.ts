/** Mirrors server/src/types.ts. Keep the two in step. */

export const SEASONS = ['all-season', 'spring', 'summer', 'fall', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

export const ITEM_STATUSES = ['active', 'laundry', 'packed', 'lent', 'archived'] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export type KitType = 'outfit' | 'kit';

export const ITEM_SORTS = ['newest', 'oldest', 'name', 'weight_asc', 'weight_desc', 'recently_updated'] as const;
export type ItemSort = (typeof ITEM_SORTS)[number];

export interface Photo {
  id: string;
  itemId: string | null;
  url: string;
  thumbUrl: string;
  originalName: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  sortOrder: number;
  createdAt: string;
}

export interface SectionRef {
  id: string;
  name: string;
  slug: string;
  icon: string;
  color: string;
}

export interface Section extends SectionRef {
  description: string;
  sortOrder: number;
  itemCount: number;
  previewPhotos: string[];
  createdAt: string;
  updatedAt: string;
}

export interface KitRef {
  id: string;
  name: string;
  type: KitType;
  occasion: string;
}

export interface Item {
  id: string;
  title: string;
  notes: string;
  brand: string;
  color: string;
  size: string;
  weightGrams: number | null;
  season: Season;
  status: ItemStatus;
  favorite: boolean;
  tags: string[];
  primaryPhotoId: string | null;
  primaryPhoto: Photo | null;
  photos: Photo[];
  sections: SectionRef[];
  kits: KitRef[];
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface KitEntry {
  item: Item;
  quantity: number;
  worn: boolean;
  packed: boolean;
  note: string;
  sortOrder: number;
}

export interface KitWeight {
  totalGrams: number;
  basePackGrams: number;
  wornGrams: number;
  packedCount: number;
  totalItemCount: number;
}

export interface Kit {
  id: string;
  name: string;
  type: KitType;
  description: string;
  occasion: string;
  season: Season;
  sectionId: string | null;
  section: SectionRef | null;
  favorite: boolean;
  isDemo: boolean;
  itemCount: number;
  previewPhotos: string[];
  weight: KitWeight;
  /** Only present when a single kit is fetched. */
  items?: KitEntry[];
  createdAt: string;
  updatedAt: string;
}

/* Request bodies */

export interface ItemFields {
  title: string;
  notes: string;
  brand: string;
  color: string;
  size: string;
  weightGrams: number | null;
  season: Season;
  tags: string[];
  sectionIds: string[];
}

export type ItemPatch = Partial<
  ItemFields & { status: ItemStatus; favorite: boolean; photoIds: string[]; primaryPhotoId: string | null }
>;

export interface SectionFields {
  name: string;
  icon: string;
  color: string;
  description: string;
}

export interface KitFields {
  name: string;
  type: KitType;
  description: string;
  occasion: string;
  season: Season;
  sectionId: string | null;
  favorite: boolean;
}

export type KitEntryPatch = Partial<Pick<KitEntry, 'quantity' | 'worn' | 'packed' | 'note'>>;

export type BulkAction =
  | { action: 'add_sections' | 'remove_sections' | 'set_sections'; sectionIds: string[] }
  | { action: 'set_status'; status: ItemStatus }
  | { action: 'set_favorite'; favorite: boolean }
  | { action: 'add_to_kit'; kitId: string }
  | { action: 'delete' };
