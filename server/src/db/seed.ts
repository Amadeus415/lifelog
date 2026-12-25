import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig } from '../config.ts';
import type { DB } from './database.ts';
import type { ItemService } from '../services/items.ts';
import type { KitService } from '../services/kits.ts';
import type { MediaService } from '../services/media.ts';
import type { SectionService } from '../services/sections.ts';
import type { Season } from '../types.ts';

export const DEFAULT_SECTIONS = [
  {
    name: 'Clothes',
    slug: 'clothes',
    icon: 'shirt',
    color: '#20808D',
    description: 'Everyday wardrobe staples, tops, bottoms, outerwear, and footwear',
  },
  {
    name: 'Work',
    slug: 'work',
    icon: 'briefcase',
    color: '#3B6E8C',
    description: 'Smart-casual and office-ready pieces for effortless weekday outfits',
  },
  {
    name: 'Going Out',
    slug: 'going-out',
    icon: 'sparkles',
    color: '#7C5A8A',
    description: 'Dinners, parties, dates, and evening wardrobe favorites',
  },
  {
    name: 'Hiking',
    slug: 'hiking',
    icon: 'mountain',
    color: '#3F7D58',
    description: 'Day-hike layers, footwear, sun protection, and trail essentials',
  },
  {
    name: 'Backpacking',
    slug: 'backpacking',
    icon: 'backpack',
    color: '#2E6F63',
    description: 'Ultralight shelter, sleep system, and multi-day backcountry gear',
  },
  {
    name: 'Camping',
    slug: 'camping',
    icon: 'tent',
    color: '#B56B3D',
    description: 'Basecamp shelter, lighting, camp warmth, and comfort gear',
  },
  {
    name: 'Hunting',
    slug: 'hunting',
    icon: 'crosshair',
    color: '#6B5B45',
    description: 'Field layers, optics, packs, and backcountry hunting essentials',
  },
  {
    name: 'Biking',
    slug: 'biking',
    icon: 'bike',
    color: '#C25943',
    description: 'Road, gravel, and mountain cycling apparel and protection',
  },
  {
    name: 'Fishing',
    slug: 'fishing',
    icon: 'fish',
    color: '#2B7A9E',
    description: 'Fly reels, sun shirts, rain shells, and river gear',
  },
] as const;

interface DemoItemDef {
  key: string;
  title: string;
  brand: string;
  color: string;
  size: string;
  weightGrams: number;
  season: Season;
  favorite: boolean;
  tags: string[];
  sections: string[];
  notes: string;
  assetFile: string;
}

const DEMO_ITEMS: DemoItemDef[] = [
  {
    key: 'sun-hoodie',
    title: 'UPF 50+ Alpine Sun Hoodie',
    brand: 'Outdoor Research',
    color: 'Sage Olive',
    size: 'L',
    weightGrams: 185,
    season: 'summer',
    favorite: true,
    tags: ['upf50', 'sun-protection', 'ultralight', 'breathable'],
    sections: ['hiking', 'fishing', 'backpacking'],
    notes: 'Go-to sunshirt for exposed ridge hikes and full days floating the river. Dries in minutes.',
    assetFile: 'sun-hoodie.jpg',
  },
  {
    key: 'headlamp',
    title: 'Rechargeable 450lm LED Headlamp',
    brand: 'Petzl',
    color: 'Matte Black / Teal',
    size: 'One Size',
    weightGrams: 75,
    season: 'all-season',
    favorite: true,
    tags: ['lighting', 'usb-c', 'red-light', 'essential'],
    sections: ['hiking', 'backpacking', 'camping', 'hunting'],
    notes: 'Red-light mode preserves night vision before dawn on hunts and around camp. USB-C rechargeable.',
    assetFile: 'headlamp.jpg',
  },
  {
    key: 'oxford-shirt',
    title: 'Heavyweight Oxford Button-Down',
    brand: 'Buck Mason',
    color: 'Off-White',
    size: 'L',
    weightGrams: 310,
    season: 'all-season',
    favorite: true,
    tags: ['oxford', 'smart-casual', 'cotton', 'wardrobe-staple'],
    sections: ['clothes', 'work', 'going-out'],
    notes: 'Pairs cleanly with dark selvedge denim for client dinners or under the charcoal chore jacket.',
    assetFile: 'oxford-shirt.jpg',
  },
  {
    key: 'selvedge-denim',
    title: '14oz Raw Selvedge Denim',
    brand: '3sixteen',
    color: 'Dark Indigo',
    size: '32x32',
    weightGrams: 680,
    season: 'all-season',
    favorite: true,
    tags: ['denim', 'selvedge', 'smart-casual', 'versatile'],
    sections: ['clothes', 'work', 'going-out'],
    notes: 'Clean dark rinse that dresses up with Chelsea boots for parties and works great at the office.',
    assetFile: 'selvedge-denim.jpg',
  },
  {
    key: 'chelsea-boots',
    title: 'Full-Grain Leather Chelsea Boots',
    brand: 'Grant Stone',
    color: 'Matte Black',
    size: '10.5',
    weightGrams: 1120,
    season: 'fall',
    favorite: true,
    tags: ['leather', 'footwear', 'smart-casual', 'evening'],
    sections: ['clothes', 'work', 'going-out'],
    notes: 'Weather-resistant rubber lug sole. Effortless go-to boot for dinners, parties, and rainy commutes.',
    assetFile: 'chelsea-boots.jpg',
  },
  {
    key: 'chore-jacket',
    title: 'Structured Wool-Blend Chore Jacket',
    brand: 'Todd Snyder',
    color: 'Charcoal Slate',
    size: 'L',
    weightGrams: 640,
    season: 'fall',
    favorite: true,
    tags: ['outerwear', 'layering', 'smart-casual', 'evening'],
    sections: ['clothes', 'work', 'going-out'],
    notes: 'Instantly pulls together a white tee or Oxford shirt for parties and evening plans.',
    assetFile: 'chore-jacket.jpg',
  },
  {
    key: 'down-puffy',
    title: '850-Fill Ultralight Down Hoody',
    brand: 'Arc’teryx',
    color: 'Slate Blue',
    size: 'L',
    weightGrams: 315,
    season: 'winter',
    favorite: true,
    tags: ['down', 'ultralight', 'insulation', 'packable'],
    sections: ['clothes', 'hiking', 'backpacking', 'camping'],
    notes: 'Packs into its own chest pocket. Warm enough for alpine camp evenings and winter city errands.',
    assetFile: 'down-puffy.jpg',
  },
  {
    key: 'merino-base',
    title: '200gsm Merino Quarter-Zip Base Layer',
    brand: 'First Lite',
    color: 'Heather Charcoal',
    size: 'L',
    weightGrams: 245,
    season: 'fall',
    favorite: false,
    tags: ['merino', 'base-layer', 'odor-resistant', 'warmth'],
    sections: ['clothes', 'hiking', 'backpacking', 'hunting'],
    notes: 'Silent, naturally odor-resistant across multi-day backcountry trips and cold morning glassing.',
    assetFile: 'merino-base.jpg',
  },
  {
    key: 'ultralight-tent',
    title: 'Ultralight 2P Trekking-Pole Tent',
    brand: 'Durston Gear',
    color: 'Sage Green',
    size: '2-Person',
    weightGrams: 890,
    season: 'summer',
    favorite: true,
    tags: ['shelter', 'ultralight', 'silnylon', 'titanium-stakes'],
    sections: ['backpacking', 'camping'],
    notes: 'Includes 8 titanium V-stakes. Sets up fly-first in under 3 minutes during mountain squalls.',
    assetFile: 'ultralight-tent.jpg',
  },
  {
    key: 'rain-shell',
    title: '3-Layer Gore-Tex Packable Shell',
    brand: 'Patagonia',
    color: 'Burnt Terracotta',
    size: 'L',
    weightGrams: 340,
    season: 'all-season',
    favorite: false,
    tags: ['waterproof', 'shell', 'windproof', 'packable'],
    sections: ['clothes', 'hiking', 'biking', 'fishing'],
    notes: 'Pit zips and helmet-compatible hood make it pull quadruple duty across trail, bike, and river.',
    assetFile: 'rain-shell.jpg',
  },
  {
    key: 'gravel-helmet',
    title: 'Aero Vent Gravel Helmet',
    brand: 'POC',
    color: 'Matte Sand',
    size: 'M/L',
    weightGrams: 260,
    season: 'all-season',
    favorite: false,
    tags: ['mips', 'protection', 'gravel', 'vented'],
    sections: ['biking'],
    notes: 'MIPS liner with eyewear garage. Comfortable on 60+ mile dirt and fire-road rides.',
    assetFile: 'gravel-helmet.jpg',
  },
  {
    key: 'fly-reel',
    title: 'CNC Machined 5wt Fly Reel',
    brand: 'Lamson',
    color: 'Matte Gunmetal',
    size: '5wt',
    weightGrams: 138,
    season: 'summer',
    favorite: false,
    tags: ['fly-fishing', 'sealed-drag', '5wt', 'trout'],
    sections: ['fishing'],
    notes: 'Sealed conical drag spooled with weight-forward floating olive line for freestone rivers.',
    assetFile: 'fly-reel.jpg',
  },
];

export class SeedManager {
  private readonly db: DB;
  private readonly config: AppConfig;
  private readonly sections: SectionService;
  private readonly items: ItemService;
  private readonly kits: KitService;
  private readonly media: MediaService;

  constructor(db: DB, config: AppConfig, sections: SectionService, items: ItemService, kits: KitService, media: MediaService) {
    this.db = db;
    this.config = config;
    this.sections = sections;
    this.items = items;
    this.kits = kits;
    this.media = media;
  }

  ensureDefaultSections(): void {
    const count = Number(
      (this.db.prepare('SELECT COUNT(*) AS c FROM sections').get() as { c: number }).c,
    );
    if (count > 0) return;

    DEFAULT_SECTIONS.forEach((sec, idx) => {
      this.sections.create({
        name: sec.name,
        slug: sec.slug,
        icon: sec.icon,
        color: sec.color,
        description: sec.description,
        sortOrder: idx,
      });
    });
  }

  async ensureInitialSeed(): Promise<void> {
    this.ensureDefaultSections();
    if (!this.config.autoSeed) return;

    const alreadySeeded = this.db
      .prepare("SELECT value FROM app_meta WHERE key = 'seeded_demo_once'")
      .get() as { value: string } | undefined;

    const itemCount = Number(
      (this.db.prepare('SELECT COUNT(*) AS c FROM items').get() as { c: number }).c,
    );

    if (!alreadySeeded && itemCount === 0) {
      await this.seedDemoCatalogue();
      this.db
        .prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('seeded_demo_once', 'true')")
        .run();
    }
  }

  async seedDemoCatalogue(): Promise<{ itemsCreated: number; kitsCreated: number }> {
    this.ensureDefaultSections();

    const existingDemo = Number(
      (this.db.prepare('SELECT COUNT(*) AS c FROM items WHERE is_demo = 1').get() as { c: number }).c,
    );
    if (existingDemo > 0) {
      return { itemsCreated: 0, kitsCreated: 0 };
    }

    const itemIdsByKey = new Map<string, string>();
    let itemsCreated = 0;

    for (const def of DEMO_ITEMS) {
      const photoIds: string[] = [];
      const assetPath = path.join(this.config.seedAssetsDir, def.assetFile);
      if (fs.existsSync(assetPath)) {
        const buffer = fs.readFileSync(assetPath);
        const saved = await this.media.saveImageBuffer(buffer, {
          originalName: def.assetFile,
        });
        photoIds.push(saved.id);
      }

      const created = this.items.create(
        {
          title: def.title,
          brand: def.brand,
          color: def.color,
          size: def.size,
          weightGrams: def.weightGrams,
          season: def.season,
          favorite: def.favorite,
          tags: def.tags,
          sectionIds: def.sections,
          photoIds,
          notes: def.notes,
        },
        { isDemo: true },
      );

      itemIdsByKey.set(def.key, created.id);
      itemsCreated += 1;
    }

    const getIds = (keys: string[]) =>
      keys.map((k) => itemIdsByKey.get(k)).filter((v): v is string => Boolean(v));

    let kitsCreated = 0;

    // 1. Outfit: Work — Smart Casual
    this.kits.create(
      {
        name: 'Work — Smart Casual',
        type: 'outfit',
        occasion: 'Office & Client Meetings',
        season: 'all-season',
        sectionId: 'work',
        favorite: true,
        description: 'Sharp, zero-thought weekday uniform. Clean lines from morning standup to dinner.',
        items: [
          { itemId: itemIdsByKey.get('oxford-shirt')!, worn: true, packed: true },
          { itemId: itemIdsByKey.get('selvedge-denim')!, worn: true, packed: true },
          { itemId: itemIdsByKey.get('chelsea-boots')!, worn: true, packed: true },
          { itemId: itemIdsByKey.get('chore-jacket')!, worn: false, packed: true, note: 'Optional outer layer' },
        ].filter((e) => Boolean(e.itemId)),
      },
      { isDemo: true },
    );
    kitsCreated += 1;

    // 2. Outfit: Friday Night / Party
    this.kits.create(
      {
        name: 'Evening & Party Go-To',
        type: 'outfit',
        occasion: 'Dinner / House Party',
        season: 'fall',
        sectionId: 'going-out',
        favorite: true,
        description: 'Elevated dark palette that feels effortless and put-together for nights out.',
        itemIds: getIds(['chore-jacket', 'oxford-shirt', 'selvedge-denim', 'chelsea-boots']),
      },
      { isDemo: true },
    );
    kitsCreated += 1;

    // 3. Kit: 3-Day Alpine Backpacking
    this.kits.create(
      {
        name: '3-Day Alpine Backpacking',
        type: 'kit',
        occasion: 'High-Country Loop',
        season: 'summer',
        sectionId: 'backpacking',
        favorite: true,
        description: 'Fast & light backcountry kit tracking base pack weight vs. worn trail layers.',
        items: [
          { itemId: itemIdsByKey.get('ultralight-tent')!, worn: false, packed: true, note: 'Includes 8 Ti stakes' },
          { itemId: itemIdsByKey.get('down-puffy')!, worn: false, packed: true, note: 'Camp insulation' },
          { itemId: itemIdsByKey.get('headlamp')!, worn: false, packed: true, note: 'Charge to 100%' },
          { itemId: itemIdsByKey.get('rain-shell')!, worn: false, packed: false, note: 'Top of pack' },
          { itemId: itemIdsByKey.get('sun-hoodie')!, worn: true, packed: true, note: 'Worn on trail' },
          { itemId: itemIdsByKey.get('merino-base')!, worn: false, packed: false, note: 'Sleep layer' },
        ].filter((e) => Boolean(e.itemId)),
      },
      { isDemo: true },
    );
    kitsCreated += 1;

    // 4. Kit: Dawn River & Trail
    this.kits.create(
      {
        name: 'Early-Season Backcountry Hunt',
        type: 'kit',
        occasion: 'Dawn Glassing & Stalk',
        season: 'fall',
        sectionId: 'hunting',
        favorite: false,
        description: 'Quiet, low-profile layers and red-light headlamp for pre-dawn approaches.',
        items: [
          { itemId: itemIdsByKey.get('merino-base')!, worn: true, packed: true },
          { itemId: itemIdsByKey.get('headlamp')!, worn: false, packed: true, note: 'Lock red-light mode' },
          { itemId: itemIdsByKey.get('down-puffy')!, worn: false, packed: false, note: 'Glassing warmth' },
        ].filter((e) => Boolean(e.itemId)),
      },
      { isDemo: true },
    );
    kitsCreated += 1;

    return { itemsCreated, kitsCreated };
  }

  clearDemoCatalogue(): { itemsDeleted: number; kitsDeleted: number } {
    const demoItems = this.db
      .prepare('SELECT id FROM items WHERE is_demo = 1')
      .all() as unknown as Array<{ id: string }>;
    for (const row of demoItems) {
      this.media.deletePhotosForItem(row.id);
    }
    const itemsRes = this.db.prepare('DELETE FROM items WHERE is_demo = 1').run();
    const kitsRes = this.db.prepare('DELETE FROM kits WHERE is_demo = 1').run();

    this.db
      .prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('seeded_demo_once', 'true')")
      .run();

    return {
      itemsDeleted: Number(itemsRes.changes),
      kitsDeleted: Number(kitsRes.changes),
    };
  }
}
