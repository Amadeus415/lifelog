export const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sections (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  icon TEXT NOT NULL DEFAULT 'folder',
  color TEXT NOT NULL DEFAULT '#20808D',
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  brand TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '',
  size TEXT NOT NULL DEFAULT '',
  weight_grams REAL,
  season TEXT NOT NULL DEFAULT 'all-season',
  status TEXT NOT NULL DEFAULT 'active',
  favorite INTEGER NOT NULL DEFAULT 0,
  tags_json TEXT NOT NULL DEFAULT '[]',
  primary_photo_id TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY,
  item_id TEXT REFERENCES items(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  thumb_filename TEXT NOT NULL,
  original_name TEXT NOT NULL DEFAULT '',
  mime_type TEXT NOT NULL DEFAULT 'image/webp',
  width INTEGER NOT NULL DEFAULT 0,
  height INTEGER NOT NULL DEFAULT 0,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS item_sections (
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  section_id TEXT NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (item_id, section_id)
);

CREATE TABLE IF NOT EXISTS kits (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'outfit',
  description TEXT NOT NULL DEFAULT '',
  occasion TEXT NOT NULL DEFAULT '',
  season TEXT NOT NULL DEFAULT 'all-season',
  section_id TEXT REFERENCES sections(id) ON DELETE SET NULL,
  favorite INTEGER NOT NULL DEFAULT 0,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS kit_items (
  kit_id TEXT NOT NULL REFERENCES kits(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL DEFAULT 1,
  worn INTEGER NOT NULL DEFAULT 0,
  packed INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (kit_id, item_id)
);

CREATE TABLE IF NOT EXISTS wants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  why TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

-- Photos of someone wearing their clothes. Deleting the photo deletes the fit.
CREATE TABLE IF NOT EXISTS fits (
  id TEXT PRIMARY KEY,
  photo_id TEXT NOT NULL UNIQUE REFERENCES photos(id) ON DELETE CASCADE,
  worn_on TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  feedback_json TEXT,
  feedback_state TEXT NOT NULL DEFAULT '',
  feedback_error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fit_items (
  fit_id TEXT NOT NULL REFERENCES fits(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  PRIMARY KEY (fit_id, item_id)
);

CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_photos_item_id ON photos(item_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_item_sections_section_id ON item_sections(section_id);
CREATE INDEX IF NOT EXISTS idx_items_updated_at ON items(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_items_status ON items(status);
CREATE INDEX IF NOT EXISTS idx_kits_type ON kits(type);
CREATE INDEX IF NOT EXISTS idx_kit_items_item_id ON kit_items(item_id);
CREATE INDEX IF NOT EXISTS idx_fit_items_item_id ON fit_items(item_id);
`;

/** Columns added after the first release, for databases that already exist. */
export const ADDED_COLUMNS = [
  // The photo as it was taken, before any cleaning up.
  { table: 'photos', column: 'original_filename', definition: 'TEXT' },
  // 'clean' when the shown version is the cleaned-up one.
  { table: 'photos', column: 'look', definition: "TEXT NOT NULL DEFAULT 'original'" },
  // How to clean it up: { box, worn, turn }.
  { table: 'photos', column: 'edit_json', definition: "TEXT NOT NULL DEFAULT '{}'" },
  // 'working' while a new item is being cleaned up and tagged, 'failed' if tagging didn't happen.
  { table: 'items', column: 'intake', definition: "TEXT NOT NULL DEFAULT ''" },
  { table: 'items', column: 'intake_error', definition: "TEXT NOT NULL DEFAULT ''" },
  // The words an item was added with, when it was described instead of photographed.
  { table: 'items', column: 'said', definition: "TEXT NOT NULL DEFAULT ''" },
];
