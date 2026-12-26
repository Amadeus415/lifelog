import crypto from 'node:crypto';
import type { DB } from '../db/database.ts';
import { nowIso, runInTransaction } from '../db/database.ts';
import { notFound } from '../middleware/error.ts';
import type { FitDTO, FitFeedback } from '../types.ts';
import { mapPhotoRow, type MediaService, type PhotoRow } from './media.ts';

interface FitRow {
  id: string;
  photo_id: string;
  worn_on: string;
  note: string;
  feedback_json: string | null;
  feedback_state: string;
  feedback_error: string;
  created_at: string;
  updated_at: string;
}

/** Photos of someone wearing their clothes: when, what, how it felt, and what Claude thought. */
export class FitService {
  private readonly db: DB;
  private readonly media: MediaService;

  constructor(db: DB, media: MediaService) {
    this.db = db;
    this.media = media;
  }

  /** Newest first. */
  list(): FitDTO[] {
    return this.load(this.db.prepare('SELECT * FROM fits ORDER BY worn_on DESC, created_at DESC').all() as unknown as FitRow[]);
  }

  getById(id: string): FitDTO {
    const row = this.db.prepare('SELECT * FROM fits WHERE id = ?').get(id) as FitRow | undefined;
    if (!row) throw notFound('That fit isn’t here any more');
    return this.load([row])[0]!;
  }

  async create(photo: { buffer: Buffer; name: string }, { wornOn, note }: { wornOn: string; note: string }): Promise<FitDTO> {
    const saved = await this.media.saveImageBuffer(photo.buffer, { originalName: photo.name });
    const id = crypto.randomUUID();
    const now = nowIso();
    this.db
      .prepare('INSERT INTO fits (id, photo_id, worn_on, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, saved.id, wornOn, note, now, now);
    return this.getById(id);
  }

  update(id: string, patch: { wornOn?: string; note?: string; itemIds?: string[] }): FitDTO {
    const fit = this.getById(id);
    runInTransaction(this.db, () => {
      this.db
        .prepare('UPDATE fits SET worn_on = ?, note = ?, updated_at = ? WHERE id = ?')
        .run(patch.wornOn ?? fit.wornOn, patch.note ?? fit.note, nowIso(), id);
      if (patch.itemIds) this.setItems(id, patch.itemIds);
    });
    return this.getById(id);
  }

  delete(id: string): void {
    // The fit goes with its photo.
    this.media.deletePhoto(this.getById(id).photo.id);
  }

  setFeedbackState(id: string, state: FitDTO['feedbackState'], error = ''): void {
    this.db.prepare('UPDATE fits SET feedback_state = ?, feedback_error = ? WHERE id = ?').run(state ?? '', error, id);
  }

  /** Keeps what Claude said, and adds the items it recognised to those already picked. */
  saveFeedback(id: string, feedback: FitFeedback): void {
    const { itemIds } = this.getById(id);
    const seen = feedback.pieces.flatMap((piece) => piece.itemId ?? []);
    runInTransaction(this.db, () => {
      this.db
        .prepare("UPDATE fits SET feedback_json = ?, feedback_state = '', feedback_error = '', updated_at = ? WHERE id = ?")
        .run(JSON.stringify(feedback), nowIso(), id);
      this.setItems(id, [...itemIds, ...seen]);
    });
  }

  private setItems(id: string, itemIds: string[]): void {
    this.db.prepare('DELETE FROM fit_items WHERE fit_id = ?').run(id);
    // Anything deleted in the meantime is left out.
    this.db
      .prepare('INSERT INTO fit_items (fit_id, item_id) SELECT ?, id FROM items WHERE id IN (SELECT value FROM json_each(?))')
      .run(id, JSON.stringify(itemIds));
  }

  private load(rows: FitRow[]): FitDTO[] {
    const photos = this.db
      .prepare('SELECT * FROM photos WHERE id IN (SELECT value FROM json_each(?))')
      .all(JSON.stringify(rows.map((r) => r.photo_id))) as unknown as PhotoRow[];
    const photoById = new Map(photos.map((photo) => [photo.id, mapPhotoRow(photo)]));
    const worn = this.db
      .prepare('SELECT fit_id, item_id FROM fit_items WHERE fit_id IN (SELECT value FROM json_each(?)) ORDER BY rowid')
      .all(JSON.stringify(rows.map((r) => r.id))) as Array<{ fit_id: string; item_id: string }>;
    const itemIds = new Map<string, string[]>();
    for (const { fit_id, item_id } of worn) itemIds.set(fit_id, [...(itemIds.get(fit_id) ?? []), item_id]);

    return rows.map((row) => ({
      id: row.id,
      photo: photoById.get(row.photo_id)!,
      wornOn: row.worn_on,
      note: row.note,
      itemIds: itemIds.get(row.id) ?? [],
      feedback: row.feedback_json ? (JSON.parse(row.feedback_json) as FitFeedback) : null,
      feedbackState: (row.feedback_state || null) as FitDTO['feedbackState'],
      feedbackError: row.feedback_error,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }
}
