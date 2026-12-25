import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { ADDED_COLUMNS, SCHEMA_SQL } from './schema.ts';

/** SQLite that compiles each statement once. Pass lists as JSON and read them with json_each, so the SQL stays the same. */
export class DB extends DatabaseSync {
  private readonly statements = new Map<string, StatementSync>();

  override prepare(sql: string): StatementSync {
    let statement = this.statements.get(sql);
    if (!statement) this.statements.set(sql, (statement = super.prepare(sql)));
    return statement;
  }
}

export function openDatabase(dbPath: string): DB {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DB(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
    // The recommended pairing with WAL: safe from corruption, without waiting for the disk on every save.
    db.exec('PRAGMA synchronous = NORMAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA_SQL);
  // SQLite's own lower() only knows English letters.
  db.function('fold', { deterministic: true }, (text) => String(text).toLowerCase());
  for (const { table, column, definition } of ADDED_COLUMNS) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as unknown as Array<{ name: string }>;
    if (!columns.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
  return db;
}

/** Changes whenever anything is written, by this process (total_changes) or another (data_version). */
export function dataRevision(db: DB): string {
  const { mine } = db.prepare('SELECT total_changes() AS mine').get() as { mine: number };
  const { data_version: others } = db.prepare('PRAGMA data_version').get() as { data_version: number };
  return `${mine}-${others}`;
}

export function runInTransaction<T>(db: DB, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'section';
}

export function nowIso(): string {
  return new Date().toISOString();
}
