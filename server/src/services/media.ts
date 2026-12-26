import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import type { AppConfig } from '../config.ts';
import type { DB } from '../db/database.ts';
import { nowIso } from '../db/database.ts';
import { badRequest, notFound } from '../middleware/error.ts';
import type { PhotoDTO, PhotoLook } from '../types.ts';
import type { PhotoEdit, Studio } from './studio.ts';

/** Left, top, right, bottom as fractions of a photo. */
export type Bounds = [number, number, number, number];

export interface PhotoRow {
  id: string;
  item_id: string | null;
  filename: string;
  thumb_filename: string;
  original_name: string;
  mime_type: string;
  width: number;
  height: number;
  size_bytes: number;
  sort_order: number;
  created_at: string;
  original_filename: string | null;
  look: PhotoLook;
  edit_json: string;
}

export function mapPhotoRow(row: PhotoRow): PhotoDTO {
  return {
    id: row.id,
    itemId: row.item_id,
    url: `/uploads/${row.filename}`,
    thumbUrl: `/uploads/${row.thumb_filename}`,
    look: row.look,
    originalName: row.original_name,
    mimeType: row.mime_type,
    width: row.width,
    height: row.height,
    sizeBytes: row.size_bytes,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
  };
}

export class MediaService {
  private readonly db: DB;
  private readonly config: AppConfig;
  private readonly studio: Studio;

  constructor(db: DB, config: AppConfig, studio: Studio) {
    this.db = db;
    this.config = config;
    this.studio = studio;
    fs.mkdirSync(this.config.displayDir, { recursive: true });
    fs.mkdirSync(this.config.thumbsDir, { recursive: true });
    fs.mkdirSync(this.config.originalsDir, { recursive: true });
  }

  async saveImageBuffer(
    buffer: Buffer,
    options: {
      originalName?: string;
      itemId?: string | null;
      sortOrder?: number;
    } = {},
  ): Promise<PhotoDTO> {
    if (!buffer || buffer.length === 0) {
      throw badRequest('Uploaded image is empty');
    }

    const id = crypto.randomUUID();
    const originalRel = `originals/${id}.webp`;
    const original = await this.readPhoto(buffer);
    const [{ displayRel, thumbRel, width, height, sizeBytes }] = await Promise.all([
      this.render(id, original),
      fs.promises.writeFile(this.file(originalRel), original),
    ]);

    const createdAt = nowIso();
    const itemId = options.itemId ?? null;
    let sortOrder = options.sortOrder ?? 0;

    if (itemId && options.sortOrder === undefined) {
      const existing = this.db
        .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM photos WHERE item_id = ?')
        .get(itemId) as { next_order: number } | undefined;
      sortOrder = existing?.next_order ?? 0;
    }

    this.db
      .prepare(
        `INSERT INTO photos (id, item_id, filename, thumb_filename, original_name, mime_type, width, height, size_bytes, sort_order, created_at, original_filename)
         VALUES (?, ?, ?, ?, ?, 'image/webp', ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        itemId,
        displayRel,
        thumbRel,
        options.originalName ?? '',
        width,
        height,
        sizeBytes,
        sortOrder,
        createdAt,
        originalRel,
      );

    if (itemId) {
      // Ensure the item has a primary photo if none is set yet
      this.db
        .prepare(
          `UPDATE items SET primary_photo_id = COALESCE(primary_photo_id, ?), updated_at = ? WHERE id = ?`,
        )
        .run(id, createdAt, itemId);
    }

    return this.getById(id);
  }

  getById(id: string): PhotoDTO {
    return mapPhotoRow(this.getRow(id));
  }

  /**
   * Shows the cleaned-up version of a photo, always worked out afresh from the photo as taken.
   * Returns where the item was found, or null when there was no clear subject and nothing changed.
   */
  async cleanUp(id: string, edit?: PhotoEdit): Promise<Bounds | null> {
    const row = this.getRow(id);
    const next = edit ?? (JSON.parse(row.edit_json) as PhotoEdit);
    const clean = await this.studio.clean(await this.readOriginal(row), next);
    if (clean) await this.show(row, clean.image, 'clean', next);
    else if (next.turn) await this.showOriginal(id, next);
    return clean?.bounds ?? null;
  }

  /** Goes back to the photo as taken. */
  async showOriginal(id: string, edit?: PhotoEdit): Promise<void> {
    const row = this.getRow(id);
    const next = edit ?? (JSON.parse(row.edit_json) as PhotoEdit);
    await this.show(row, await sharp(await this.readOriginal(row)).rotate(next.turn ?? 0).toBuffer(), 'original', next);
  }

  /** Changes which version shows, or turns it. */
  async restyle(id: string, change: { look?: PhotoLook; turnBy?: number }): Promise<PhotoDTO> {
    const row = this.getRow(id);
    const edit = JSON.parse(row.edit_json) as PhotoEdit;
    if (change.turnBy) edit.turn = ((edit.turn ?? 0) + change.turnBy) % 360;
    if ((change.look ?? row.look) === 'original') await this.showOriginal(id, edit);
    else if (!(await this.cleanUp(id, edit)) && !change.turnBy) {
      throw badRequest('Couldn’t find a clear subject in this photo, so it stays as it is.');
    }
    return this.getById(id);
  }

  /** Part of a photo, saved as a photo of its own. */
  async cutFrom(id: string, [left, top, right, bottom]: Bounds): Promise<PhotoDTO> {
    const row = this.getRow(id);
    const original = await this.readOriginal(row);
    const { width, height } = await sharp(original).metadata();
    const margin = 0.02 * Math.max((right - left) * width, (bottom - top) * height);
    const x = Math.max(0, Math.round(left * width - margin));
    const y = Math.max(0, Math.round(top * height - margin));
    const crop = await sharp(original)
      .extract({
        left: x,
        top: y,
        width: Math.min(width - x, Math.round((right - left) * width + margin * 2)),
        height: Math.min(height - y, Math.round((bottom - top) * height + margin * 2)),
      })
      .png()
      .toBuffer();
    return this.saveImageBuffer(crop, { originalName: row.original_name });
  }

  /** The photo as taken, at a size Claude sees without resizing, so its coordinates line up. */
  async forClaude(id: string): Promise<{ jpeg: Buffer; width: number; height: number }> {
    const { data, info } = await sharp(await this.readOriginal(this.getRow(id)))
      .resize(1400, 1400, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer({ resolveWithObject: true });
    return { jpeg: data, width: info.width, height: info.height };
  }

  listUnattached(): PhotoDTO[] {
    const rows = this.db
      .prepare('SELECT * FROM photos WHERE item_id IS NULL AND id NOT IN (SELECT photo_id FROM fits) ORDER BY created_at DESC')
      .all() as unknown as PhotoRow[];
    return rows.map(mapPhotoRow);
  }

  deletePhoto(id: string): void {
    const row = this.getRow(id);
    this.db.prepare('DELETE FROM photos WHERE id = ?').run(id);
    this.removeFiles(row);

    if (row.item_id) {
      // If this was the primary photo, promote the next available photo
      const item = this.db
        .prepare('SELECT primary_photo_id FROM items WHERE id = ?')
        .get(row.item_id) as { primary_photo_id: string | null } | undefined;
      if (item && item.primary_photo_id === id) {
        const nextPhoto = this.db
          .prepare('SELECT id FROM photos WHERE item_id = ? ORDER BY sort_order ASC, created_at ASC LIMIT 1')
          .get(row.item_id) as { id: string } | undefined;
        this.db
          .prepare('UPDATE items SET primary_photo_id = ?, updated_at = ? WHERE id = ?')
          .run(nextPhoto?.id ?? null, nowIso(), row.item_id);
      }
    }
  }

  deletePhotosForItem(itemId: string): void {
    const rows = this.db
      .prepare('SELECT * FROM photos WHERE item_id = ?')
      .all(itemId) as unknown as PhotoRow[];
    for (const row of rows) {
      this.removeFiles(row);
    }
  }

  private getRow(id: string): PhotoRow {
    const row = this.db.prepare('SELECT * FROM photos WHERE id = ?').get(id) as PhotoRow | undefined;
    if (!row) throw notFound(`Photo ${id} not found`);
    return row;
  }

  private file(relative: string): string {
    return path.join(this.config.uploadsDir, relative);
  }

  /** Upright, a sensible size, and in one format whatever came in. */
  private async readPhoto(buffer: Buffer): Promise<Buffer> {
    const convert = (input: Buffer) =>
      sharp(input, { failOn: 'none' })
        .rotate() // Honors EXIF orientation from phone cameras
        .resize(2400, 2400, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 92, effort: 3 })
        .toBuffer();
    try {
      return await convert(buffer);
    } catch {
      const decoded = await this.studio.decode(buffer);
      if (!decoded) throw badRequest('Unsupported or corrupted image file');
      return convert(decoded);
    }
  }

  /** Photos added before originals were kept use what was stored then. */
  private async readOriginal(row: PhotoRow): Promise<Buffer> {
    if (row.original_filename) return fs.promises.readFile(this.file(row.original_filename));
    const relative = `originals/${row.id}.webp`;
    await fs.promises.copyFile(this.file(row.filename), this.file(relative));
    this.db.prepare('UPDATE photos SET original_filename = ? WHERE id = ?').run(relative, row.id);
    return fs.promises.readFile(this.file(relative));
  }

  /** Writes the display and thumbnail files. Names are never reused, because browsers cache them for good. */
  private async render(id: string, image: Buffer, version = '') {
    const displayRel = `display/${id}${version}.webp`;
    const thumbRel = `thumbs/${id}${version}.webp`;
    const [{ width, height, size }] = await Promise.all([
      sharp(image)
        .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 86, effort: 4 })
        .toFile(this.file(displayRel)),
      sharp(image)
        .resize(640, 800, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 82, effort: 4 })
        .toFile(this.file(thumbRel)),
    ]);
    return { displayRel, thumbRel, width, height, sizeBytes: size };
  }

  private async show(row: PhotoRow, image: Buffer, look: PhotoLook, edit: PhotoEdit): Promise<void> {
    const next = await this.render(row.id, image, `-${crypto.randomUUID().slice(0, 8)}`);
    const { changes } = this.db
      .prepare('UPDATE photos SET filename = ?, thumb_filename = ?, width = ?, height = ?, size_bytes = ?, look = ?, edit_json = ? WHERE id = ?')
      .run(next.displayRel, next.thumbRel, next.width, next.height, next.sizeBytes, look, JSON.stringify(edit), row.id);
    // Deleted in the meantime: don't leave the new files behind.
    const stale = changes ? row : { filename: next.displayRel, thumb_filename: next.thumbRel };
    this.safeUnlink(this.file(stale.filename));
    this.safeUnlink(this.file(stale.thumb_filename));
  }

  private removeFiles(row: PhotoRow): void {
    this.safeUnlink(this.file(row.filename));
    this.safeUnlink(this.file(row.thumb_filename));
    if (row.original_filename) this.safeUnlink(this.file(row.original_filename));
  }

  private safeUnlink(filePath: string): void {
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch {
      // ignore cleanup failures
    }
  }
}
