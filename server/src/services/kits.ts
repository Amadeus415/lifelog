import crypto from 'node:crypto';
import type { DB } from '../db/database.ts';
import { nowIso, runInTransaction } from '../db/database.ts';
import { notFound } from '../middleware/error.ts';
import type {
  KitDTO,
  KitItemEntryDTO,
  KitType,
  KitWeightSummaryDTO,
  Season,
  SectionRefDTO,
} from '../types.ts';
import { ItemService } from './items.ts';
import { SectionService } from './sections.ts';

interface KitRow {
  id: string;
  name: string;
  type: KitType;
  description: string;
  occasion: string;
  season: Season;
  section_id: string | null;
  favorite: number;
  is_demo: number;
  created_at: string;
  updated_at: string;
}

interface KitItemRow {
  kit_id: string;
  item_id: string;
  quantity: number;
  worn: number;
  packed: number;
  note: string;
  sort_order: number;
}

export interface KitItemInput {
  itemId: string;
  quantity?: number;
  worn?: boolean;
  packed?: boolean;
  note?: string;
}

export class KitService {
  private readonly db: DB;
  private readonly items: ItemService;
  private readonly sections: SectionService;

  constructor(db: DB, items: ItemService, sections: SectionService) {
    this.db = db;
    this.items = items;
    this.sections = sections;
  }

  list(query: { type?: KitType; section?: string; q?: string; favorite?: boolean } = {}): KitDTO[] {
    const rows = this.db
      .prepare('SELECT * FROM kits ORDER BY favorite DESC, updated_at DESC')
      .all() as unknown as KitRow[];

    let resolvedSectionId: string | null = null;
    if (query.section) {
      const resolved = this.sections.resolveSectionIds([query.section]);
      if (resolved.length === 0) return [];
      resolvedSectionId = resolved[0]!;
    }

    const hydrated = this.hydrateKits(rows, false);
    const search = (query.q ?? '').trim().toLowerCase();

    return hydrated.filter((kit) => {
      if (query.type && kit.type !== query.type) return false;
      if (query.favorite !== undefined && kit.favorite !== query.favorite) return false;
      if (resolvedSectionId && kit.sectionId !== resolvedSectionId) return false;
      if (search) {
        const hay = `${kit.name} ${kit.description} ${kit.occasion} ${kit.section?.name ?? ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });
  }

  /** Every kit with its items filled in. */
  listFull(): KitDTO[] {
    const rows = this.db.prepare('SELECT * FROM kits ORDER BY favorite DESC, updated_at DESC').all() as unknown as KitRow[];
    return this.hydrateKits(rows, true);
  }

  getById(id: string): KitDTO {
    const row = this.db.prepare('SELECT * FROM kits WHERE id = ?').get(id) as KitRow | undefined;
    if (!row) {
      throw notFound(`Kit ${id} not found`);
    }
    return this.hydrateKits([row], true)[0]!;
  }

  create(
    input: {
      name: string;
      type?: KitType;
      description?: string;
      occasion?: string;
      season?: Season;
      sectionId?: string | null;
      favorite?: boolean;
      itemIds?: string[];
      items?: KitItemInput[];
    },
    options: { isDemo?: boolean } = {},
  ): KitDTO {
    const id = crypto.randomUUID();
    const now = nowIso();

    let resolvedSectionId: string | null = null;
    if (input.sectionId) {
      const resolved = this.sections.resolveSectionIds([input.sectionId]);
      resolvedSectionId = resolved[0] ?? null;
    }

    const entries: KitItemInput[] =
      input.items ??
      (input.itemIds ?? []).map((itemId) => ({
        itemId,
        quantity: 1,
        worn: false,
        packed: false,
        note: '',
      }));

    runInTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO kits (
            id, name, type, description, occasion, season, section_id,
            favorite, is_demo, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.name.trim(),
          input.type ?? 'outfit',
          input.description ?? '',
          input.occasion ?? '',
          input.season ?? 'all-season',
          resolvedSectionId,
          input.favorite ? 1 : 0,
          options.isDemo ? 1 : 0,
          now,
          now,
        );

      const insertEntry = this.db.prepare(
        `INSERT OR REPLACE INTO kit_items (kit_id, item_id, quantity, worn, packed, note, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      entries.forEach((entry, idx) => {
        const exists = this.db.prepare('SELECT id FROM items WHERE id = ?').get(entry.itemId);
        if (exists) {
          insertEntry.run(
            id,
            entry.itemId,
            entry.quantity ?? 1,
            entry.worn ? 1 : 0,
            entry.packed ? 1 : 0,
            entry.note ?? '',
            idx,
          );
        }
      });
    });

    return this.getById(id);
  }

  update(
    id: string,
    input: {
      name?: string;
      type?: KitType;
      description?: string;
      occasion?: string;
      season?: Season;
      sectionId?: string | null;
      favorite?: boolean;
      itemIds?: string[];
      items?: KitItemInput[];
    },
  ): KitDTO {
    const current = this.db.prepare('SELECT * FROM kits WHERE id = ?').get(id) as KitRow | undefined;
    if (!current) {
      throw notFound(`Kit ${id} not found`);
    }

    let nextSectionId = current.section_id;
    if (input.sectionId !== undefined) {
      if (input.sectionId === null) {
        nextSectionId = null;
      } else {
        const resolved = this.sections.resolveSectionIds([input.sectionId]);
        nextSectionId = resolved[0] ?? null;
      }
    }

    const now = nowIso();
    runInTransaction(this.db, () => {
      this.db
        .prepare(
          `UPDATE kits
           SET name = ?, type = ?, description = ?, occasion = ?, season = ?,
               section_id = ?, favorite = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          input.name !== undefined ? input.name.trim() : current.name,
          input.type ?? current.type,
          input.description ?? current.description,
          input.occasion ?? current.occasion,
          input.season ?? current.season,
          nextSectionId,
          input.favorite !== undefined ? (input.favorite ? 1 : 0) : current.favorite,
          now,
          id,
        );

      if (input.items !== undefined || input.itemIds !== undefined) {
        const entries: KitItemInput[] =
          input.items ??
          (input.itemIds ?? []).map((itemId) => ({
            itemId,
            quantity: 1,
            worn: false,
            packed: false,
            note: '',
          }));
        this.db.prepare('DELETE FROM kit_items WHERE kit_id = ?').run(id);
        const insertEntry = this.db.prepare(
          `INSERT OR REPLACE INTO kit_items (kit_id, item_id, quantity, worn, packed, note, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        );
        entries.forEach((entry, idx) => {
          const exists = this.db.prepare('SELECT id FROM items WHERE id = ?').get(entry.itemId);
          if (exists) {
            insertEntry.run(
              id,
              entry.itemId,
              entry.quantity ?? 1,
              entry.worn ? 1 : 0,
              entry.packed ? 1 : 0,
              entry.note ?? '',
              idx,
            );
          }
        });
      }
    });

    return this.getById(id);
  }

  addOrUpdateItems(kitId: string, entries: KitItemInput[]): KitDTO {
    const kit = this.db.prepare('SELECT id FROM kits WHERE id = ?').get(kitId);
    if (!kit) throw notFound(`Kit ${kitId} not found`);

    const now = nowIso();
    runInTransaction(this.db, () => {
      const nextOrderRow = this.db
        .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM kit_items WHERE kit_id = ?')
        .get(kitId) as { next_order: number };
      let nextOrder = nextOrderRow.next_order;

      const existingStmt = this.db.prepare(
        'SELECT sort_order FROM kit_items WHERE kit_id = ? AND item_id = ?',
      );
      const upsertStmt = this.db.prepare(
        `INSERT OR REPLACE INTO kit_items (kit_id, item_id, quantity, worn, packed, note, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );

      for (const entry of entries) {
        const exists = this.db.prepare('SELECT id FROM items WHERE id = ?').get(entry.itemId);
        if (!exists) continue;
        const prev = existingStmt.get(kitId, entry.itemId) as { sort_order: number } | undefined;
        upsertStmt.run(
          kitId,
          entry.itemId,
          entry.quantity ?? 1,
          entry.worn ? 1 : 0,
          entry.packed ? 1 : 0,
          entry.note ?? '',
          prev ? prev.sort_order : nextOrder++,
        );
      }

      this.db.prepare('UPDATE kits SET updated_at = ? WHERE id = ?').run(now, kitId);
    });

    return this.getById(kitId);
  }

  updateItemEntry(
    kitId: string,
    itemId: string,
    patch: { quantity?: number; worn?: boolean; packed?: boolean; note?: string },
  ): KitDTO {
    const current = this.db
      .prepare('SELECT * FROM kit_items WHERE kit_id = ? AND item_id = ?')
      .get(kitId, itemId) as KitItemRow | undefined;
    if (!current) {
      throw notFound(`Item ${itemId} not in kit ${kitId}`);
    }

    this.db
      .prepare(
        `UPDATE kit_items
         SET quantity = ?, worn = ?, packed = ?, note = ?
         WHERE kit_id = ? AND item_id = ?`,
      )
      .run(
        patch.quantity ?? current.quantity,
        patch.worn !== undefined ? (patch.worn ? 1 : 0) : current.worn,
        patch.packed !== undefined ? (patch.packed ? 1 : 0) : current.packed,
        patch.note !== undefined ? patch.note : current.note,
        kitId,
        itemId,
      );

    this.db.prepare('UPDATE kits SET updated_at = ? WHERE id = ?').run(nowIso(), kitId);
    return this.getById(kitId);
  }

  removeItem(kitId: string, itemId: string): KitDTO {
    const kit = this.db.prepare('SELECT id FROM kits WHERE id = ?').get(kitId);
    if (!kit) throw notFound(`Kit ${kitId} not found`);

    this.db.prepare('DELETE FROM kit_items WHERE kit_id = ? AND item_id = ?').run(kitId, itemId);
    this.db.prepare('UPDATE kits SET updated_at = ? WHERE id = ?').run(nowIso(), kitId);
    return this.getById(kitId);
  }

  resetChecklist(kitId: string): KitDTO {
    const kit = this.db.prepare('SELECT id FROM kits WHERE id = ?').get(kitId);
    if (!kit) throw notFound(`Kit ${kitId} not found`);

    this.db.prepare('UPDATE kit_items SET packed = 0 WHERE kit_id = ?').run(kitId);
    this.db.prepare('UPDATE kits SET updated_at = ? WHERE id = ?').run(nowIso(), kitId);
    return this.getById(kitId);
  }

  delete(id: string): void {
    const kit = this.db.prepare('SELECT id FROM kits WHERE id = ?').get(id);
    if (!kit) throw notFound(`Kit ${id} not found`);
    this.db.prepare('DELETE FROM kits WHERE id = ?').run(id);
  }

  private hydrateKits(rows: KitRow[], includeItems: boolean): KitDTO[] {
    if (rows.length === 0) return [];

    const kitItemRows = this.db
      .prepare(
        'SELECT * FROM kit_items WHERE kit_id IN (SELECT value FROM json_each(?)) ORDER BY sort_order ASC',
      )
      .all(JSON.stringify(rows.map((r) => r.id))) as unknown as KitItemRow[];

    const allItemIds = [...new Set(kitItemRows.map((r) => r.item_id))];
    const itemMap = this.items.getByIds(allItemIds);

    const sectionIds = rows.map((r) => r.section_id).filter((s): s is string => Boolean(s));
    const sectionMap: Map<string, SectionRefDTO> = this.sections.getRefsByIds(sectionIds);

    const entriesByKit = new Map<string, KitItemEntryDTO[]>();
    for (const row of kitItemRows) {
      const item = itemMap.get(row.item_id);
      if (!item) continue;
      const list = entriesByKit.get(row.kit_id) ?? [];
      list.push({
        item,
        quantity: Number(row.quantity),
        worn: Boolean(row.worn),
        packed: Boolean(row.packed),
        note: row.note,
        sortOrder: Number(row.sort_order),
      });
      entriesByKit.set(row.kit_id, list);
    }

    return rows.map((row) => {
      const entries = entriesByKit.get(row.id) ?? [];
      let totalGrams = 0;
      let basePackGrams = 0;
      let wornGrams = 0;
      let packedCount = 0;

      const previewPhotos: string[] = [];
      for (const entry of entries) {
        const weight = (entry.item.weightGrams ?? 0) * entry.quantity;
        totalGrams += weight;
        if (entry.worn) {
          wornGrams += weight;
        } else {
          basePackGrams += weight;
        }
        if (entry.packed) {
          packedCount += 1;
        }
        if (entry.item.primaryPhoto && previewPhotos.length < 4) {
          previewPhotos.push(entry.item.primaryPhoto.thumbUrl);
        }
      }

      const weightSummary: KitWeightSummaryDTO = {
        totalGrams: Math.round(totalGrams),
        basePackGrams: Math.round(basePackGrams),
        wornGrams: Math.round(wornGrams),
        packedCount,
        totalItemCount: entries.length,
      };

      return {
        id: row.id,
        name: row.name,
        type: row.type,
        description: row.description,
        occasion: row.occasion,
        season: row.season,
        sectionId: row.section_id,
        section: row.section_id ? (sectionMap.get(row.section_id) ?? null) : null,
        favorite: Boolean(row.favorite),
        isDemo: Boolean(row.is_demo),
        itemCount: entries.length,
        previewPhotos,
        weight: weightSummary,
        ...(includeItems ? { items: entries } : {}),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    });
  }
}
