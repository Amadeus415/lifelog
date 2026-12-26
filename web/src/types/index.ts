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
  /** Which version is showing: cleaned up, or as it was taken. */
  look: 'clean' | 'original';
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
  /** 'working' while a new item is being cleaned up and tagged; 'failed' if it still needs details. */
  intake: 'working' | 'failed' | null;
  intakeError: string;
  /** The words it was added with, or '' if it wasn't described. */
  said: string;
  createdAt: string;
  updatedAt: string;
}

/** Something to get. */
export interface Want {
  id: string;
  name: string;
  why: string;
  createdAt: string;
}

export type FitVerdict = 'too-tight' | 'close' | 'right' | 'relaxed' | 'too-loose' | 'unclear';

export interface FitFeedback {
  summary: string;
  pieces: Array<{ name: string; itemId: string | null; fit: FitVerdict; note: string }>;
  tips: string[];
  gaps: Array<{ name: string; why: string }>;
}

/** One photo of you wearing your clothes. */
export interface Fit {
  id: string;
  photo: Photo;
  /** YYYY-MM-DD */
  wornOn: string;
  note: string;
  itemIds: string[];
  feedback: FitFeedback | null;
  /** 'working' while Claude is looking; 'failed' with the reason in feedbackError. */
  feedbackState: 'working' | 'failed' | null;
  feedbackError: string;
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

export type FitPatch = Partial<Pick<Fit, 'wornOn' | 'note' | 'itemIds'>>;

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

/* AI. Mirrors server/src/services/claude.ts and advisor.ts. */

export interface AiStatus {
  ready: boolean;
  enabled: boolean;
  account: string | null;
  reason: string;
}

export type AnswerBlock =
  | { type: 'text'; text: string }
  | { type: 'items'; title: string; items: string[] }
  | { type: 'outfit'; kind: KitType; name: string; items: string[]; why: string }
  | { type: 'gap'; name: string; why: string; priority: 'essential' | 'useful' | 'nice' }
  | { type: 'next'; questions: string[] };

export interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

/* Google Photos. Mirrors server/src/services/googlePhotos.ts. */

export interface SavedGooglePhotosAlbum {
  id: string;
  url: string;
  title: string;
  photoCount: number;
  lastSyncedAt: string;
}

export interface GooglePhotosStatus {
  configured: boolean;
  source: 'database' | 'env' | 'none';
  clientIdPreview: string | null;
  connected: boolean;
  accountEmail: string | null;
  redirectUri: string;
  savedAlbums: SavedGooglePhotosAlbum[];
}

export interface GooglePhotosCredentials {
  clientId: string;
  clientSecret: string;
}

export interface PickerSession {
  sessionId: string;
  pickerUri: string;
  /** Same picker, but its window closes itself after Done. */
  autocloseUri: string;
  mediaItemsSet: boolean;
  pollIntervalMs: number;
  timeoutMs: number;
  expireTime: string | null;
}

export interface PickedPhoto {
  id: string;
  filename: string;
  mimeType: string;
  width: number;
  height: number;
  createTime: string | null;
  previewUrl: string;
  alreadyImported?: boolean;
}

export interface PickedMedia {
  mediaItems: PickedPhoto[];
  skippedVideosCount: number;
}

export interface ShareLinkResult extends PickedMedia {
  sessionId: string;
  title: string | null;
  resolvedUrl: string;
  newCount: number;
  savedAlbum: SavedGooglePhotosAlbum | null;
}

export type GooglePhotosImport = { mediaItems: Array<{ id: string }> } & (
  | { mode: 'attach_to_item'; itemId: string }
  | { mode: 'one_item' | 'separate_items'; sectionIds: string[] }
);
