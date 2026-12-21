import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import type { AppConfig } from '../config.js';
import type { DB } from '../db/database.js';
import { nowIso } from '../db/database.js';
import { badRequest, notFound } from '../middleware/error.js';
import type { PhotoDTO } from '../types.js';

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
}

export function mapPhotoRow(row: PhotoRow): PhotoDTO {
  return {
    id: row.id,
    itemId: row.item_id,
    url: `/uploads/${row.filename}`,
    thumbUrl: `/uploads/${row.thumb_filename}`,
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
  constructor(
    private readonly db: DB,
    private readonly config: AppConfig,
  ) {
    fs.mkdirSync(this.config.displayDir, { recursive: true });
    fs.mkdirSync(this.config.thumbsDir, { recursive: true });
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
    const displayRel = `display/${id}.webp`;
    const thumbRel = `thumbs/${id}.webp`;
    const displayAbs = path.join(this.config.uploadsDir, displayRel);
    const thumbAbs = path.join(this.config.uploadsDir, thumbRel);

    let width = 0;
    let height = 0;
    let sizeBytes = 0;

    try {
      const displayResult = await sharp(buffer, { failOn: 'none' })
        .rotate() // Honors EXIF orientation from phone cameras
        .resize({
          width: 1600,
          height: 1600,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality: 86, effort: 4 })
        .toFile(displayAbs);

      width = displayResult.width;
      height = displayResult.height;
      sizeBytes = displayResult.size;

      await sharp(buffer, { failOn: 'none' })
        .rotate()
        .resize({
          width: 640,
          height: 800,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality: 82, effort: 4 })
        .toFile(thumbAbs);
    } catch {
      this.safeUnlink(displayAbs);
      this.safeUnlink(thumbAbs);
      throw badRequest('Unsupported or corrupted image file');
    }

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
        `INSERT INTO photos (id, item_id, filename, thumb_filename, original_name, mime_type, width, height, size_bytes, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, 'image/webp', ?, ?, ?, ?, ?)`,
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
    const row = this.db.prepare('SELECT * FROM photos WHERE id = ?').get(id) as PhotoRow | undefined;
    if (!row) {
      throw notFound(`Photo ${id} not found`);
    }
    return mapPhotoRow(row);
  }

  listUnattached(): PhotoDTO[] {
    const rows = this.db
      .prepare('SELECT * FROM photos WHERE item_id IS NULL ORDER BY created_at DESC')
      .all() as unknown as PhotoRow[];
    return rows.map(mapPhotoRow);
  }

  deletePhoto(id: string): void {
    const row = this.db.prepare('SELECT * FROM photos WHERE id = ?').get(id) as PhotoRow | undefined;
    if (!row) {
      throw notFound(`Photo ${id} not found`);
    }

    this.db.prepare('DELETE FROM photos WHERE id = ?').run(id);
    this.removeFiles(row.filename, row.thumb_filename);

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
      .prepare('SELECT filename, thumb_filename FROM photos WHERE item_id = ?')
      .all(itemId) as unknown as Array<{ filename: string; thumb_filename: string }>;
    for (const row of rows) {
      this.removeFiles(row.filename, row.thumb_filename);
    }
  }

  private removeFiles(filename: string, thumbFilename: string): void {
    this.safeUnlink(path.join(this.config.uploadsDir, filename));
    this.safeUnlink(path.join(this.config.uploadsDir, thumbFilename));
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
