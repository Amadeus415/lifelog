import crypto from 'node:crypto';
import type { DB } from '../db/database.ts';
import { nowIso, runInTransaction } from '../db/database.ts';
import { badRequest, notFound } from '../middleware/error.ts';
import type {
  IntakeState,
  ItemDTO,
  ItemSort,
  ItemStatus,
  KitRefDTO,
  KitType,
  PhotoDTO,
  Season,
  SectionRefDTO,
} from '../types.ts';
import { mapPhotoRow, MediaService, type PhotoRow } from './media.ts';
import { SectionService } from './sections.ts';

interface ItemRow {
  id: string;
  title: string;
  notes: string;
  brand: string;
  color: string;
  size: string;
  weight_grams: number | null;
  season: Season;
  status: ItemStatus;
  favorite: number;
  tags_json: string;
  primary_photo_id: string | null;
  is_demo: number;
  intake: string;
  intake_error: string;
  created_at: string;
  updated_at: string;
}

export interface ItemListQuery {
  sections?: string[];
  sectionMatch?: 'any' | 'all';
  q?: string;
  tags?: string[];
  season?: string;
  status?: string;
  favorite?: boolean;
  brand?: string;
  color?: string;
  sort?: ItemSort;
  limit?: number;
  offset?: number;
}

export interface ItemFacets {
  tags: Array<{ name: string; count: number }>;
  brands: Array<{ name: string; count: number }>;
  seasons: Array<{ name: string; count: number }>;
  statuses: Array<{ name: string; count: number }>;
}

export interface ItemListResponse {
  items: ItemDTO[];
  total: number;
  facets: ItemFacets;
}

function normalizeTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    const clean = raw.trim().toLowerCase().replace(/^#+/, '');
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      result.push(clean);
    }
  }
  return result;
}

function parseTags(json: string): string[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === 'string') : [];
  } catch {
    return [];
  }
}

export class ItemService {
  private readonly db: DB;
  private readonly media: MediaService;
  private readonly sections: SectionService;

  constructor(db: DB, media: MediaService, sections: SectionService) {
    this.db = db;
    this.media = media;
    this.sections = sections;
  }

  list(query: ItemListQuery = {}): ItemListResponse {
    const allRows = this.db.prepare('SELECT * FROM items').all() as unknown as ItemRow[];
    const hydrated = this.hydrateItems(allRows);

    // Resolve requested sections (ids or slugs)
    const requestedSections = query.sections?.filter(Boolean) ?? [];
    let resolvedSectionIds: string[] | null = null;
    if (requestedSections.length > 0) {
      resolvedSectionIds = this.sections.resolveSectionIds(requestedSections);
      if (resolvedSectionIds.length === 0) {
        return {
          items: [],
          total: 0,
          facets: this.buildFacets([]),
        };
      }
    }

    const matchMode = query.sectionMatch === 'all' ? 'all' : 'any';
    const searchTerms = (query.q ?? '')
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    const requestedTags = normalizeTags(query.tags ?? []);

    // Filter pipeline
    const filtered = hydrated.filter((item) => {
      // Status filter: exclude archived by default unless explicitly asked
      if (query.status && query.status !== 'all') {
        if (item.status !== query.status) return false;
      } else if (!query.status) {
        if (item.status === 'archived') return false;
      }

      if (query.favorite !== undefined && item.favorite !== query.favorite) {
        return false;
      }

      if (query.season && query.season !== 'all') {
        if (item.season !== query.season) return false;
      }

      if (query.brand) {
        if (item.brand.toLowerCase() !== query.brand.toLowerCase()) return false;
      }

      if (query.color) {
        if (!item.color.toLowerCase().includes(query.color.toLowerCase())) return false;
      }

      if (resolvedSectionIds && resolvedSectionIds.length > 0) {
        const itemSectionIds = new Set(item.sections.map((s) => s.id));
        if (matchMode === 'all') {
          if (!resolvedSectionIds.every((sid) => itemSectionIds.has(sid))) return false;
        } else {
          if (!resolvedSectionIds.some((sid) => itemSectionIds.has(sid))) return false;
        }
      }

      if (requestedTags.length > 0) {
        const itemTagSet = new Set(item.tags);
        if (!requestedTags.every((t) => itemTagSet.has(t))) return false;
      }

      if (searchTerms.length > 0) {
        const haystack = [
          item.title,
          item.brand,
          item.notes,
          item.color,
          item.size,
          item.season,
          item.status,
          ...item.tags,
          ...item.sections.map((s) => `${s.name} ${s.slug}`),
          ...item.kits.map((k) => `${k.name} ${k.occasion}`),
        ]
          .join(' ')
          .toLowerCase();

        if (!searchTerms.every((term) => haystack.includes(term))) {
          return false;
        }
      }

      return true;
    });

    const sort = query.sort ?? 'newest';
    filtered.sort((a, b) => {
      switch (sort) {
        case 'oldest':
          return a.createdAt.localeCompare(b.createdAt);
        case 'name':
          return a.title.localeCompare(b.title);
        case 'weight_asc': {
          const aw = a.weightGrams ?? Number.POSITIVE_INFINITY;
          const bw = b.weightGrams ?? Number.POSITIVE_INFINITY;
          return aw - bw || a.title.localeCompare(b.title);
        }
        case 'weight_desc': {
          const aw = a.weightGrams ?? -1;
          const bw = b.weightGrams ?? -1;
          return bw - aw || a.title.localeCompare(b.title);
        }
        case 'recently_updated':
          return b.updatedAt.localeCompare(a.updatedAt);
        case 'newest':
        default:
          return b.createdAt.localeCompare(a.createdAt);
      }
    });

    const total = filtered.length;
    const facets = this.buildFacets(filtered);

    const offset = Math.max(0, query.offset ?? 0);
    const limit = query.limit ? Math.min(500, Math.max(1, query.limit)) : total || 100;
    const paged = filtered.slice(offset, offset + limit);

    return { items: paged, total, facets };
  }

  getById(id: string): ItemDTO {
    const row = this.db.prepare('SELECT * FROM items WHERE id = ?').get(id) as ItemRow | undefined;
    if (!row) {
      throw notFound(`Item ${id} not found`);
    }
    return this.hydrateItems([row])[0]!;
  }

  getByIds(ids: string[]): Map<string, ItemDTO> {
    const map = new Map<string, ItemDTO>();
    if (ids.length === 0) return map;
    const placeholders = ids.map(() => '?').join(', ');
    const rows = this.db
      .prepare(`SELECT * FROM items WHERE id IN (${placeholders})`)
      .all(...ids) as unknown as ItemRow[];
    for (const item of this.hydrateItems(rows)) {
      map.set(item.id, item);
    }
    return map;
  }

  create(
    input: {
      title: string;
      notes?: string;
      brand?: string;
      color?: string;
      size?: string;
      weightGrams?: number | null;
      season?: Season;
      status?: ItemStatus;
      favorite?: boolean;
      tags?: string[];
      sectionIds?: string[];
      photoIds?: string[];
      primaryPhotoId?: string | null;
    },
    options: { isDemo?: boolean } = {},
  ): ItemDTO {
    const id = crypto.randomUUID();
    const now = nowIso();
    const tags = normalizeTags(input.tags ?? []);
    const resolvedSections = this.sections.resolveSectionIds(input.sectionIds ?? []);
    const photoIds = [...new Set(input.photoIds ?? [])];

    runInTransaction(this.db, () => {
      const initialPrimary =
        input.primaryPhotoId && photoIds.includes(input.primaryPhotoId)
          ? input.primaryPhotoId
          : (photoIds[0] ?? null);

      this.db
        .prepare(
          `INSERT INTO items (
            id, title, notes, brand, color, size, weight_grams, season, status,
            favorite, tags_json, primary_photo_id, is_demo, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.title.trim(),
          input.notes ?? '',
          input.brand ?? '',
          input.color ?? '',
          input.size ?? '',
          input.weightGrams ?? null,
          input.season ?? 'all-season',
          input.status ?? 'active',
          input.favorite ? 1 : 0,
          JSON.stringify(tags),
          initialPrimary,
          options.isDemo ? 1 : 0,
          now,
          now,
        );

      const attachSection = this.db.prepare(
        'INSERT OR IGNORE INTO item_sections (item_id, section_id, created_at) VALUES (?, ?, ?)',
      );
      for (const sectionId of resolvedSections) {
        attachSection.run(id, sectionId, now);
      }

      if (photoIds.length > 0) {
        const attachPhoto = this.db.prepare(
          'UPDATE photos SET item_id = ?, sort_order = ? WHERE id = ?',
        );
        photoIds.forEach((photoId, idx) => {
          attachPhoto.run(id, idx, photoId);
        });
      }
    });

    return this.getById(id);
  }

  update(
    id: string,
    input: {
      title?: string;
      notes?: string;
      brand?: string;
      color?: string;
      size?: string;
      weightGrams?: number | null;
      season?: Season;
      status?: ItemStatus;
      favorite?: boolean;
      tags?: string[];
      sectionIds?: string[];
      photoIds?: string[];
      primaryPhotoId?: string | null;
    },
  ): ItemDTO {
    const current = this.db.prepare('SELECT * FROM items WHERE id = ?').get(id) as ItemRow | undefined;
    if (!current) {
      throw notFound(`Item ${id} not found`);
    }

    const now = nowIso();
    const nextTags = input.tags !== undefined ? normalizeTags(input.tags) : parseTags(current.tags_json);

    runInTransaction(this.db, () => {
      if (input.photoIds !== undefined) {
        const uniquePhotoIds = [...new Set(input.photoIds)];
        const attachPhoto = this.db.prepare(
          'UPDATE photos SET item_id = ?, sort_order = ? WHERE id = ?',
        );
        uniquePhotoIds.forEach((photoId, idx) => {
          attachPhoto.run(id, idx, photoId);
        });
      }

      let nextPrimaryPhotoId = current.primary_photo_id;
      if (input.primaryPhotoId !== undefined) {
        if (input.primaryPhotoId === null) {
          nextPrimaryPhotoId = null;
        } else {
          const photo = this.db
            .prepare('SELECT id FROM photos WHERE id = ? AND (item_id = ? OR item_id IS NULL)')
            .get(input.primaryPhotoId, id) as { id: string } | undefined;
          if (!photo) {
            throw badRequest(`Photo ${input.primaryPhotoId} does not belong to this item`);
          }
          this.db.prepare('UPDATE photos SET item_id = ? WHERE id = ?').run(id, input.primaryPhotoId);
          nextPrimaryPhotoId = input.primaryPhotoId;
        }
      } else if (!nextPrimaryPhotoId && input.photoIds && input.photoIds.length > 0) {
        nextPrimaryPhotoId = input.photoIds[0]!;
      }

      this.db
        .prepare(
          `UPDATE items
           SET title = ?, notes = ?, brand = ?, color = ?, size = ?,
               weight_grams = ?, season = ?, status = ?, favorite = ?,
               tags_json = ?, primary_photo_id = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          input.title !== undefined ? input.title.trim() : current.title,
          input.notes !== undefined ? input.notes : current.notes,
          input.brand !== undefined ? input.brand : current.brand,
          input.color !== undefined ? input.color : current.color,
          input.size !== undefined ? input.size : current.size,
          input.weightGrams !== undefined ? input.weightGrams : current.weight_grams,
          input.season !== undefined ? input.season : current.season,
          input.status !== undefined ? input.status : current.status,
          input.favorite !== undefined ? (input.favorite ? 1 : 0) : current.favorite,
          JSON.stringify(nextTags),
          nextPrimaryPhotoId,
          now,
          id,
        );

      // Naming it by hand settles an item that couldn't be filled in from its photo.
      if (input.title !== undefined && current.intake === 'failed') this.setIntake(id, null);

      if (input.sectionIds !== undefined) {
        const resolved = this.sections.resolveSectionIds(input.sectionIds);
        this.db.prepare('DELETE FROM item_sections WHERE item_id = ?').run(id);
        const attach = this.db.prepare(
          'INSERT OR IGNORE INTO item_sections (item_id, section_id, created_at) VALUES (?, ?, ?)',
        );
        for (const sectionId of resolved) {
          attach.run(id, sectionId, now);
        }
      }
    });

    return this.getById(id);
  }

  delete(id: string): void {
    const existing = this.db.prepare('SELECT id FROM items WHERE id = ?').get(id);
    if (!existing) {
      throw notFound(`Item ${id} not found`);
    }
    this.media.deletePhotosForItem(id);
    this.db.prepare('DELETE FROM items WHERE id = ?').run(id);
  }

  bulkAction(input: {
    itemIds: string[];
    action:
      | 'add_sections'
      | 'remove_sections'
      | 'set_sections'
      | 'set_status'
      | 'set_favorite'
      | 'add_to_kit'
      | 'delete';
    sectionIds?: string[];
    status?: ItemStatus;
    favorite?: boolean;
    kitId?: string;
  }): { affected: number } {
    const uniqueItemIds = [...new Set(input.itemIds)];
    if (uniqueItemIds.length === 0) return { affected: 0 };

    if (input.action === 'delete') {
      for (const itemId of uniqueItemIds) {
        this.media.deletePhotosForItem(itemId);
      }
    }

    const now = nowIso();
    let affected = 0;

    runInTransaction(this.db, () => {
      switch (input.action) {
        case 'add_sections': {
          const resolved = this.sections.resolveSectionIds(input.sectionIds ?? []);
          if (resolved.length === 0) throw badRequest('sectionIds required for add_sections');
          const stmt = this.db.prepare(
            'INSERT OR IGNORE INTO item_sections (item_id, section_id, created_at) VALUES (?, ?, ?)',
          );
          const touch = this.db.prepare('UPDATE items SET updated_at = ? WHERE id = ?');
          for (const itemId of uniqueItemIds) {
            for (const sectionId of resolved) {
              stmt.run(itemId, sectionId, now);
            }
            const res = touch.run(now, itemId);
            affected += Number(res.changes);
          }
          break;
        }
        case 'remove_sections': {
          const resolved = this.sections.resolveSectionIds(input.sectionIds ?? []);
          if (resolved.length === 0) throw badRequest('sectionIds required for remove_sections');
          const stmt = this.db.prepare(
            'DELETE FROM item_sections WHERE item_id = ? AND section_id = ?',
          );
          const touch = this.db.prepare('UPDATE items SET updated_at = ? WHERE id = ?');
          for (const itemId of uniqueItemIds) {
            for (const sectionId of resolved) {
              stmt.run(itemId, sectionId);
            }
            const res = touch.run(now, itemId);
            affected += Number(res.changes);
          }
          break;
        }
        case 'set_sections': {
          const resolved = this.sections.resolveSectionIds(input.sectionIds ?? []);
          const del = this.db.prepare('DELETE FROM item_sections WHERE item_id = ?');
          const add = this.db.prepare(
            'INSERT OR IGNORE INTO item_sections (item_id, section_id, created_at) VALUES (?, ?, ?)',
          );
          const touch = this.db.prepare('UPDATE items SET updated_at = ? WHERE id = ?');
          for (const itemId of uniqueItemIds) {
            del.run(itemId);
            for (const sectionId of resolved) {
              add.run(itemId, sectionId, now);
            }
            const res = touch.run(now, itemId);
            affected += Number(res.changes);
          }
          break;
        }
        case 'set_status': {
          if (!input.status) throw badRequest('status required for set_status');
          const stmt = this.db.prepare('UPDATE items SET status = ?, updated_at = ? WHERE id = ?');
          for (const itemId of uniqueItemIds) {
            const res = stmt.run(input.status, now, itemId);
            affected += Number(res.changes);
          }
          break;
        }
        case 'set_favorite': {
          if (input.favorite === undefined) throw badRequest('favorite required for set_favorite');
          const stmt = this.db.prepare('UPDATE items SET favorite = ?, updated_at = ? WHERE id = ?');
          for (const itemId of uniqueItemIds) {
            const res = stmt.run(input.favorite ? 1 : 0, now, itemId);
            affected += Number(res.changes);
          }
          break;
        }
        case 'add_to_kit': {
          if (!input.kitId) throw badRequest('kitId required for add_to_kit');
          const kitExists = this.db.prepare('SELECT id FROM kits WHERE id = ?').get(input.kitId);
          if (!kitExists) throw notFound(`Kit ${input.kitId} not found`);
          const nextOrderRow = this.db
            .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM kit_items WHERE kit_id = ?')
            .get(input.kitId) as { next_order: number };
          let order = nextOrderRow.next_order;
          const stmt = this.db.prepare(
            'INSERT OR IGNORE INTO kit_items (kit_id, item_id, quantity, worn, packed, note, sort_order) VALUES (?, ?, 1, 0, 0, \'\', ?)',
          );
          for (const itemId of uniqueItemIds) {
            const res = stmt.run(input.kitId, itemId, order++);
            affected += Number(res.changes);
          }
          this.db.prepare('UPDATE kits SET updated_at = ? WHERE id = ?').run(now, input.kitId);
          break;
        }
        case 'delete': {
          const stmt = this.db.prepare('DELETE FROM items WHERE id = ?');
          for (const itemId of uniqueItemIds) {
            const res = stmt.run(itemId);
            affected += Number(res.changes);
          }
          break;
        }
      }
    });

    return { affected };
  }

  setIntake(id: string, state: IntakeState, error = ''): void {
    this.db.prepare('UPDATE items SET intake = ?, intake_error = ? WHERE id = ?').run(state ?? '', error, id);
  }

  /** Items whose cleaning up and tagging was cut short, such as by a restart. */
  listUnfinished(): string[] {
    const rows = this.db.prepare("SELECT id FROM items WHERE intake = 'working' ORDER BY created_at").all();
    return (rows as Array<{ id: string }>).map((row) => row.id);
  }

  listAllTags(): Array<{ name: string; count: number }> {
    const rows = this.db
      .prepare("SELECT tags_json FROM items WHERE status != 'archived'")
      .all() as unknown as Array<{ tags_json: string }>;
    const counts = new Map<string, number>();
    for (const row of rows) {
      for (const tag of parseTags(row.tags_json)) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }

  private hydrateItems(rows: ItemRow[]): ItemDTO[] {
    if (rows.length === 0) return [];
    const itemIds = rows.map((r) => r.id);
    const placeholders = itemIds.map(() => '?').join(', ');

    // Photos
    const photoRows = this.db
      .prepare(
        `SELECT * FROM photos WHERE item_id IN (${placeholders}) ORDER BY sort_order ASC, created_at ASC`,
      )
      .all(...itemIds) as unknown as PhotoRow[];
    const photosByItem = new Map<string, PhotoDTO[]>();
    for (const p of photoRows) {
      if (!p.item_id) continue;
      const list = photosByItem.get(p.item_id) ?? [];
      list.push(mapPhotoRow(p));
      photosByItem.set(p.item_id, list);
    }

    // Sections
    const sectionRows = this.db
      .prepare(
        `SELECT isec.item_id, s.id, s.name, s.slug, s.icon, s.color
         FROM item_sections isec
         JOIN sections s ON s.id = isec.section_id
         WHERE isec.item_id IN (${placeholders})
         ORDER BY s.sort_order ASC, s.name ASC`,
      )
      .all(...itemIds) as unknown as Array<SectionRefDTO & { item_id: string }>;
    const sectionsByItem = new Map<string, SectionRefDTO[]>();
    for (const s of sectionRows) {
      const list = sectionsByItem.get(s.item_id) ?? [];
      list.push({ id: s.id, name: s.name, slug: s.slug, icon: s.icon, color: s.color });
      sectionsByItem.set(s.item_id, list);
    }

    // Kits
    const kitRows = this.db
      .prepare(
        `SELECT ki.item_id, k.id, k.name, k.type, k.occasion
         FROM kit_items ki
         JOIN kits k ON k.id = ki.kit_id
         WHERE ki.item_id IN (${placeholders})
         ORDER BY k.updated_at DESC`,
      )
      .all(...itemIds) as unknown as Array<{
      item_id: string;
      id: string;
      name: string;
      type: KitType;
      occasion: string;
    }>;
    const kitsByItem = new Map<string, KitRefDTO[]>();
    for (const k of kitRows) {
      const list = kitsByItem.get(k.item_id) ?? [];
      list.push({ id: k.id, name: k.name, type: k.type, occasion: k.occasion });
      kitsByItem.set(k.item_id, list);
    }

    return rows.map((row) => {
      const photos = photosByItem.get(row.id) ?? [];
      const primaryPhoto =
        (row.primary_photo_id ? photos.find((p) => p.id === row.primary_photo_id) : undefined) ??
        photos[0] ??
        null;

      return {
        id: row.id,
        title: row.title,
        notes: row.notes,
        brand: row.brand,
        color: row.color,
        size: row.size,
        weightGrams: row.weight_grams !== null && row.weight_grams !== undefined ? Number(row.weight_grams) : null,
        season: row.season,
        status: row.status,
        favorite: Boolean(row.favorite),
        tags: parseTags(row.tags_json),
        primaryPhotoId: primaryPhoto?.id ?? null,
        primaryPhoto,
        photos,
        sections: sectionsByItem.get(row.id) ?? [],
        kits: kitsByItem.get(row.id) ?? [],
        isDemo: Boolean(row.is_demo),
        intake: row.intake === 'working' || row.intake === 'failed' ? row.intake : null,
        intakeError: row.intake_error,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    });
  }

  private buildFacets(items: ItemDTO[]): ItemFacets {
    const tagCounts = new Map<string, number>();
    const brandCounts = new Map<string, number>();
    const seasonCounts = new Map<string, number>();
    const statusCounts = new Map<string, number>();

    for (const item of items) {
      for (const tag of item.tags) {
        tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
      }
      if (item.brand) {
        brandCounts.set(item.brand, (brandCounts.get(item.brand) ?? 0) + 1);
      }
      seasonCounts.set(item.season, (seasonCounts.get(item.season) ?? 0) + 1);
      statusCounts.set(item.status, (statusCounts.get(item.status) ?? 0) + 1);
    }

    const toSorted = (map: Map<string, number>) =>
      [...map.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

    return {
      tags: toSorted(tagCounts),
      brands: toSorted(brandCounts),
      seasons: toSorted(seasonCounts),
      statuses: toSorted(statusCounts),
    };
  }
}
