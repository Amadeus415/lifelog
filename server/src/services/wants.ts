import crypto from 'node:crypto';
import type { DB } from '../db/database.ts';
import { nowIso } from '../db/database.ts';
import { notFound } from '../middleware/error.ts';
import type { WantDTO } from '../types.ts';

/** Things to get: a short list, newest last. */
export class WantService {
  private readonly db: DB;

  constructor(db: DB) {
    this.db = db;
  }

  list(): WantDTO[] {
    const rows = this.db.prepare('SELECT id, name, why, created_at FROM wants ORDER BY created_at').all();
    return (rows as Array<{ id: string; name: string; why: string; created_at: string }>).map(({ created_at, ...want }) => ({
      ...want,
      createdAt: created_at,
    }));
  }

  /** Adding the same thing twice keeps the first. */
  create({ name, why }: { name: string; why: string }): WantDTO {
    const existing = this.list().find((w) => w.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing;
    const want = { id: crypto.randomUUID(), name, why, createdAt: nowIso() };
    this.db.prepare('INSERT INTO wants (id, name, why, created_at) VALUES (?, ?, ?, ?)').run(want.id, name, why, want.createdAt);
    return want;
  }

  delete(id: string): void {
    const { changes } = this.db.prepare('DELETE FROM wants WHERE id = ?').run(id);
    if (!changes) throw notFound('That isn’t on your list any more');
  }
}
