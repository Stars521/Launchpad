import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { decryptSecret, ensureVaultKey } from './crypto.js';

export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(process.cwd(), 'data');

fs.mkdirSync(DATA_DIR, { recursive: true });
ensureVaultKey(DATA_DIR);

export const DB_PATH = path.join(DATA_DIR, 'launchpad.db');
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA wal_autocheckpoint = 10;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT 'folder',
    color TEXT NOT NULL DEFAULT 'indigo',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    url TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    tags TEXT NOT NULL DEFAULT '[]',
    icon_type TEXT NOT NULL DEFAULT 'auto',
    icon_value TEXT NOT NULL DEFAULT '',
    accent_color TEXT NOT NULL DEFAULT 'indigo',
    pinned INTEGER NOT NULL DEFAULT 0,
    open_in_new_tab INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    visit_count INTEGER NOT NULL DEFAULT 0,
    last_visited_at TEXT,
    last_status TEXT NOT NULL DEFAULT 'unknown',
    last_latency_ms INTEGER,
    last_checked_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_sites_category_id ON sites(category_id);
  CREATE INDEX IF NOT EXISTS idx_sites_pinned ON sites(pinned);

  CREATE TABLE IF NOT EXISTS favicon_cache (
    cache_key TEXT PRIMARY KEY,
    content_type TEXT NOT NULL,
    data BLOB NOT NULL,
    fetched_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Idempotent schema migrations for existing SQLite files
const siteColumns = new Set(
  (db.prepare('PRAGMA table_info(sites)').all() as Array<{ name: string }>).map((c) => c.name)
);
if (!siteColumns.has('login_username')) {
  db.exec("ALTER TABLE sites ADD COLUMN login_username TEXT NOT NULL DEFAULT ''");
}
if (!siteColumns.has('login_password_enc')) {
  db.exec("ALTER TABLE sites ADD COLUMN login_password_enc TEXT NOT NULL DEFAULT ''");
}
if (!siteColumns.has('auto_copy_password')) {
  db.exec('ALTER TABLE sites ADD COLUMN auto_copy_password INTEGER NOT NULL DEFAULT 0');
}

export interface CategoryRow {
  id: number;
  name: string;
  icon: string;
  color: string;
  sort_order: number;
  created_at: string;
}

export interface SiteRow {
  id: number;
  title: string;
  url: string;
  description: string;
  category_id: number | null;
  tags: string;
  icon_type: 'auto' | 'lucide' | 'monogram' | 'custom';
  icon_value: string;
  accent_color: string;
  pinned: number;
  open_in_new_tab: number;
  sort_order: number;
  visit_count: number;
  last_visited_at: string | null;
  last_status: 'unknown' | 'online' | 'offline';
  last_latency_ms: number | null;
  last_checked_at: string | null;
  login_username: string;
  login_password_enc: string;
  auto_copy_password: number;
  created_at: string;
  updated_at: string;
}

export function serializeSite(row: SiteRow) {
  let parsedTags: string[] = [];
  try {
    const raw = JSON.parse(row.tags);
    if (Array.isArray(raw)) {
      parsedTags = raw.filter((t): t is string => typeof t === 'string');
    }
  } catch {
    parsedTags = [];
  }

  const loginPassword = row.login_password_enc
    ? decryptSecret(row.login_password_enc, DATA_DIR)
    : '';

  return {
    id: row.id,
    title: row.title,
    url: row.url,
    description: row.description,
    categoryId: row.category_id,
    tags: parsedTags,
    iconType: row.icon_type,
    iconValue: row.icon_value,
    accentColor: row.accent_color,
    pinned: Boolean(row.pinned),
    openInNewTab: Boolean(row.open_in_new_tab),
    sortOrder: row.sort_order,
    visitCount: row.visit_count,
    lastVisitedAt: row.last_visited_at,
    lastStatus: row.last_status,
    lastLatencyMs: row.last_latency_ms,
    lastCheckedAt: row.last_checked_at,
    loginUsername: row.login_username || '',
    loginPassword,
    autoCopyPassword: Boolean(row.auto_copy_password),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function serializeCategory(row: CategoryRow) {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon,
    color: row.color,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
  };
}

export function checkpointWal(mode: 'PASSIVE' | 'TRUNCATE' = 'PASSIVE'): void {
  try {
    db.exec(`PRAGMA wal_checkpoint(${mode})`);
  } catch {
    // ignore if db is already closed
  }
}

export function seedStarterDataIfEmpty(): void {
  const catCount = (db.prepare('SELECT COUNT(*) as c FROM categories').get() as { c: number }).c;
  const siteCount = (db.prepare('SELECT COUNT(*) as c FROM sites').get() as { c: number }).c;
  if (catCount > 0 || siteCount > 0) return;

  const insertCat = db.prepare(
    'INSERT INTO categories (name, icon, color, sort_order) VALUES (?, ?, ?, ?)'
  );
  const commonCat = insertCat.run('常用服务', 'server', 'indigo', 0);
  insertCat.run('运维面板', 'layout-grid', 'cyan', 1);

  const commonCatId = Number(commonCat.lastInsertRowid);
  const insertSite = db.prepare(`
    INSERT INTO sites (
      title, url, description, category_id, tags,
      icon_type, icon_value, accent_color, pinned, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertSite.run(
    '示例控制台',
    'https://panel.example.com/',
    '可点击右侧编辑或删除该示例',
    commonCatId,
    JSON.stringify(['示例', '面板']),
    'lucide',
    'server',
    'indigo',
    1,
    0
  );

  insertSite.run(
    '服务监控',
    'https://status.example.com/',
    '可点击右上角添加你的常用网址',
    commonCatId,
    JSON.stringify(['示例', '监控']),
    'lucide',
    'activity',
    'cyan',
    0,
    1
  );
}
