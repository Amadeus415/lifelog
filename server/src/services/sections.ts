import crypto from 'node:crypto';
import type { DB } from '../db/database.ts';
import { nowIso, runInTransaction, slugify } from '../db/database.ts';
import { conflict, notFound } from '../middleware/error.ts';
import type { SectionDTO, SectionRefDTO } from '../types.ts';

interface SectionRow {
  id: string;
  name: string;
  slug: string;
  icon: string;
  color: string;
  description: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export class SectionService {
  private readonly db: DB;

  constructor(db: DB) {
    this.db = db;
  }

  list(): SectionDTO[] {
    const rows = this.db
      .prepare('SELECT * FROM sections ORDER BY sort_order ASC, name ASC')
      .all() as unknown as SectionRow[];

    const counts = new Map<string, number>();
    const countRows = this.db
      .prepare(
        `SELECT isec.section_id, COUNT(*) AS cnt
         FROM item_sections isec
         JOIN items i ON i.id = isec.item_id
         WHERE i.status != 'archived'
         GROUP BY isec.section_id`,
      )
      .all() as unknown as Array<{ section_id: string; cnt: number }>;
    for (const r of countRows) {
      counts.set(r.section_id, Number(r.cnt));
    }

    const previews = new Map<string, string[]>();
    const previewRows = this.db
      .prepare(
        `SELECT isec.section_id, p.thumb_filename
         FROM item_sections isec
         JOIN items i ON i.id = isec.item_id
         JOIN photos p ON p.id = i.primary_photo_id
         WHERE i.status != 'archived'
         ORDER BY i.favorite DESC, i.updated_at DESC`,
      )
      .all() as unknown as Array<{ section_id: string; thumb_filename: string }>;

    for (const r of previewRows) {
      const arr = previews.get(r.section_id) ?? [];
      if (arr.length < 4) {
        arr.push(`/uploads/${r.thumb_filename}`);
        previews.set(r.section_id, arr);
      }
    }

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      icon: row.icon,
      color: row.color,
      description: row.description,
      sortOrder: row.sort_order,
      itemCount: counts.get(row.id) ?? 0,
      previewPhotos: previews.get(row.id) ?? [],
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  getByIdOrSlug(idOrSlug: string): SectionDTO {
    const row = this.db
      .prepare('SELECT * FROM sections WHERE id = ? OR slug = ?')
      .get(idOrSlug, idOrSlug) as SectionRow | undefined;
    if (!row) {
      throw notFound(`Section '${idOrSlug}' not found`);
    }
    const all = this.list();
    return all.find((s) => s.id === row.id)!;
  }

  resolveSectionIds(idsOrSlugs: string[]): string[] {
    if (idsOrSlugs.length === 0) return [];
    const unique = [...new Set(idsOrSlugs.map((v) => v.trim()).filter(Boolean))];
    if (unique.length === 0) return [];

    const resolved: string[] = [];
    const stmt = this.db.prepare('SELECT id FROM sections WHERE id = ? OR slug = ?');
    for (const key of unique) {
      const row = stmt.get(key, key) as { id: string } | undefined;
      if (row) {
        resolved.push(row.id);
      }
    }
    return [...new Set(resolved)];
  }

  create(input: {
    name: string;
    slug?: string;
    icon?: string;
    color?: string;
    description?: string;
    sortOrder?: number;
  }): SectionDTO {
    const slug = slugify(input.slug ?? input.name);
    const existing = this.db.prepare('SELECT id FROM sections WHERE slug = ?').get(slug);
    if (existing) {
      throw conflict(`A section with slug '${slug}' already exists`);
    }

    const maxOrder = this.db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM sections')
      .get() as { next_order: number };

    const id = crypto.randomUUID();
    const now = nowIso();

    this.db
      .prepare(
        `INSERT INTO sections (id, name, slug, icon, color, description, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.name.trim(),
        slug,
        input.icon ?? 'folder',
        input.color ?? '#20808D',
        input.description ?? '',
        input.sortOrder ?? maxOrder.next_order,
        now,
        now,
      );

    return this.getByIdOrSlug(id);
  }

  update(
    idOrSlug: string,
    input: {
      name?: string;
      slug?: string;
      icon?: string;
      color?: string;
      description?: string;
      sortOrder?: number;
    },
  ): SectionDTO {
    const current = this.db
      .prepare('SELECT * FROM sections WHERE id = ? OR slug = ?')
      .get(idOrSlug, idOrSlug) as SectionRow | undefined;
    if (!current) {
      throw notFound(`Section '${idOrSlug}' not found`);
    }

    const nextSlug = input.slug ? slugify(input.slug) : current.slug;
    if (nextSlug !== current.slug) {
      const duplicate = this.db
        .prepare('SELECT id FROM sections WHERE slug = ? AND id != ?')
        .get(nextSlug, current.id);
      if (duplicate) {
        throw conflict(`A section with slug '${nextSlug}' already exists`);
      }
    }

    this.db
      .prepare(
        `UPDATE sections
         SET name = ?, slug = ?, icon = ?, color = ?, description = ?, sort_order = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        input.name?.trim() ?? current.name,
        nextSlug,
        input.icon ?? current.icon,
        input.color ?? current.color,
        input.description ?? current.description,
        input.sortOrder ?? current.sort_order,
        nowIso(),
        current.id,
      );

    return this.getByIdOrSlug(current.id);
  }

  delete(idOrSlug: string): void {
    const current = this.db
      .prepare('SELECT id FROM sections WHERE id = ? OR slug = ?')
      .get(idOrSlug, idOrSlug) as { id: string } | undefined;
    if (!current) {
      throw notFound(`Section '${idOrSlug}' not found`);
    }
    this.db.prepare('DELETE FROM sections WHERE id = ?').run(current.id);
  }

  reorder(sectionIds: string[]): SectionDTO[] {
    runInTransaction(this.db, () => {
      const stmt = this.db.prepare('UPDATE sections SET sort_order = ?, updated_at = ? WHERE id = ?');
      const now = nowIso();
      sectionIds.forEach((id, index) => {
        stmt.run(index, now, id);
      });
    });
    return this.list();
  }

  getRefsByIds(ids: string[]): Map<string, SectionRefDTO> {
    const map = new Map<string, SectionRefDTO>();
    if (ids.length === 0) return map;
    const rows = this.db
      .prepare('SELECT id, name, slug, icon, color FROM sections ORDER BY sort_order ASC, name ASC')
      .all() as unknown as SectionRefDTO[];
    const set = new Set(ids);
    for (const r of rows) {
      if (set.has(r.id)) {
        map.set(r.id, { ...r });
      }
    }
    return map;
  }
}
