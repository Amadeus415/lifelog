import { z } from 'zod';

export const SEASONS = ['all-season', 'spring', 'summer', 'fall', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

export const ITEM_STATUSES = ['active', 'laundry', 'packed', 'lent', 'archived'] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const KIT_TYPES = ['outfit', 'kit'] as const;
export type KitType = (typeof KIT_TYPES)[number];

export const ITEM_SORTS = [
  'newest',
  'oldest',
  'name',
  'weight_asc',
  'weight_desc',
  'recently_updated',
] as const;
export type ItemSort = (typeof ITEM_SORTS)[number];

export const PHOTO_LOOKS = ['clean', 'original'] as const;
export type PhotoLook = (typeof PHOTO_LOOKS)[number];

/** 'working' while a new item is being cleaned up and tagged; 'failed' if it still needs details. */
export type IntakeState = 'working' | 'failed' | null;

export interface PhotoDTO {
  id: string;
  itemId: string | null;
  url: string;
  thumbUrl: string;
  /** Which version is showing: cleaned up, or as it was taken. */
  look: PhotoLook;
  originalName: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  sortOrder: number;
  createdAt: string;
}

export interface SectionDTO {
  id: string;
  name: string;
  slug: string;
  icon: string;
  color: string;
  description: string;
  sortOrder: number;
  itemCount: number;
  previewPhotos: string[];
  createdAt: string;
  updatedAt: string;
}

export interface SectionRefDTO {
  id: string;
  name: string;
  slug: string;
  icon: string;
  color: string;
}

export interface KitRefDTO {
  id: string;
  name: string;
  type: KitType;
  occasion: string;
}

export interface ItemDTO {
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
  primaryPhoto: PhotoDTO | null;
  photos: PhotoDTO[];
  sections: SectionRefDTO[];
  kits: KitRefDTO[];
  isDemo: boolean;
  intake: IntakeState;
  intakeError: string;
  /** The words it was added with, or '' if it wasn't described. */
  said: string;
  createdAt: string;
  updatedAt: string;
}

export interface WantDTO {
  id: string;
  name: string;
  why: string;
  createdAt: string;
}

export const FIT_VERDICTS = ['too-tight', 'close', 'right', 'relaxed', 'too-loose', 'unclear'] as const;
export type FitVerdict = (typeof FIT_VERDICTS)[number];

export interface FitFeedback {
  summary: string;
  pieces: Array<{ name: string; itemId: string | null; fit: FitVerdict; note: string }>;
  tips: string[];
  gaps: Array<{ name: string; why: string }>;
}

/** One photo of someone wearing their clothes. */
export interface FitDTO {
  id: string;
  photo: PhotoDTO;
  /** YYYY-MM-DD, as it was where they were. */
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

export interface KitItemEntryDTO {
  item: ItemDTO;
  quantity: number;
  worn: boolean;
  packed: boolean;
  note: string;
  sortOrder: number;
}

export interface KitWeightSummaryDTO {
  totalGrams: number;
  basePackGrams: number;
  wornGrams: number;
  packedCount: number;
  totalItemCount: number;
}

export interface KitDTO {
  id: string;
  name: string;
  type: KitType;
  description: string;
  occasion: string;
  season: Season;
  sectionId: string | null;
  section: SectionRefDTO | null;
  favorite: boolean;
  isDemo: boolean;
  itemCount: number;
  previewPhotos: string[];
  weight: KitWeightSummaryDTO;
  items?: KitItemEntryDTO[];
  createdAt: string;
  updatedAt: string;
}

export const CreateSectionSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(60),
  slug: z.string().trim().min(1).max(60).optional(),
  icon: z.string().trim().min(1).max(40).default('folder'),
  color: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a 6-digit hex').default('#20808D'),
  description: z.string().trim().max(240).default(''),
  sortOrder: z.number().int().min(0).optional(),
});

export const UpdateSectionSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  slug: z.string().trim().min(1).max(60).optional(),
  icon: z.string().trim().min(1).max(40).optional(),
  color: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  description: z.string().trim().max(240).optional(),
  sortOrder: z.number().int().min(0).optional(),
});

export const ReorderSectionsSchema = z.object({
  sectionIds: z.array(z.string().min(1)).min(1),
});

export const CreateItemSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(140),
  notes: z.string().trim().max(4000).default(''),
  brand: z.string().trim().max(100).default(''),
  color: z.string().trim().max(60).default(''),
  size: z.string().trim().max(40).default(''),
  weightGrams: z.number().min(0).max(500000).nullable().optional(),
  season: z.enum(SEASONS).default('all-season'),
  status: z.enum(ITEM_STATUSES).default('active'),
  favorite: z.boolean().default(false),
  tags: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
  sectionIds: z.array(z.string().min(1)).default([]),
  photoIds: z.array(z.string().min(1)).default([]),
  primaryPhotoId: z.string().min(1).nullable().optional(),
});

export const UpdateItemSchema = z.object({
  title: z.string().trim().min(1).max(140).optional(),
  notes: z.string().trim().max(4000).optional(),
  brand: z.string().trim().max(100).optional(),
  color: z.string().trim().max(60).optional(),
  size: z.string().trim().max(40).optional(),
  weightGrams: z.number().min(0).max(500000).nullable().optional(),
  season: z.enum(SEASONS).optional(),
  status: z.enum(ITEM_STATUSES).optional(),
  favorite: z.boolean().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
  sectionIds: z.array(z.string().min(1)).optional(),
  photoIds: z.array(z.string().min(1)).optional(),
  primaryPhotoId: z.string().min(1).nullable().optional(),
});

export const BulkItemsSchema = z.object({
  itemIds: z.array(z.string().min(1)).min(1),
  action: z.enum([
    'add_sections',
    'remove_sections',
    'set_sections',
    'set_status',
    'set_favorite',
    'add_to_kit',
    'delete',
  ]),
  sectionIds: z.array(z.string().min(1)).optional(),
  status: z.enum(ITEM_STATUSES).optional(),
  favorite: z.boolean().optional(),
  kitId: z.string().min(1).optional(),
});

export const KitItemInputSchema = z.object({
  itemId: z.string().min(1),
  quantity: z.number().int().min(1).max(99).default(1),
  worn: z.boolean().default(false),
  packed: z.boolean().default(false),
  note: z.string().trim().max(240).default(''),
});

export const CreateKitSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  type: z.enum(KIT_TYPES).default('outfit'),
  description: z.string().trim().max(2000).default(''),
  occasion: z.string().trim().max(80).default(''),
  season: z.enum(SEASONS).default('all-season'),
  sectionId: z.string().min(1).nullable().optional(),
  favorite: z.boolean().default(false),
  itemIds: z.array(z.string().min(1)).optional(),
  items: z.array(KitItemInputSchema).optional(),
});

export const UpdateKitSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  type: z.enum(KIT_TYPES).optional(),
  description: z.string().trim().max(2000).optional(),
  occasion: z.string().trim().max(80).optional(),
  season: z.enum(SEASONS).optional(),
  sectionId: z.string().min(1).nullable().optional(),
  favorite: z.boolean().optional(),
  itemIds: z.array(z.string().min(1)).optional(),
  items: z.array(KitItemInputSchema).optional(),
});

export const UpsertKitItemsSchema = z.object({
  items: z.array(KitItemInputSchema).min(1),
});

export const UpdateKitItemEntrySchema = z.object({
  quantity: z.number().int().min(1).max(99).optional(),
  worn: z.boolean().optional(),
  packed: z.boolean().optional(),
  note: z.string().trim().max(240).optional(),
});

export const UpdatePhotoSchema = z.object({
  look: z.enum(PHOTO_LOOKS).optional(),
  /** Turns the photo this many degrees clockwise from how it shows now. */
  turnBy: z.union([z.literal(90), z.literal(180), z.literal(270)]).optional(),
});

export const CreateWantSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(140),
  why: z.string().trim().max(600).default(''),
});

export const DescribeSchema = z.object({
  text: z.string().trim().min(1, 'Say what to add').max(2000),
  sectionIds: z.array(z.string().min(1)).default([]),
});

const Day = z.string().date();
const FitNote = z.string().trim().max(2000);

export const CreateFitSchema = z.object({
  wornOn: Day.default(() => new Date().toLocaleDateString('en-CA')),
  note: FitNote.default(''),
});

export const UpdateFitSchema = z.object({
  wornOn: Day.optional(),
  note: FitNote.optional(),
  itemIds: z.array(z.string().min(1)).optional(),
});

export const AboutSchema = z.object({ about: z.string().trim().max(4000) });

export const AskSchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().trim().min(1).max(20000) }))
    .min(1)
    .max(40),
});
