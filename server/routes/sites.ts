import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { encryptSecret } from '../crypto.js';
import { DATA_DIR, db, serializeSite, type SiteRow } from '../db.js';
import { checkSiteHealth, deriveTitleFromUrl, normalizeUrl } from '../utils/fetchMeta.js';

const router = Router();
router.use(requireAuth);

const VALID_ICON_TYPES = new Set(['auto', 'lucide', 'monogram', 'custom']);
const ACCENT_PALETTE = ['indigo', 'cyan', 'emerald', 'violet', 'amber', 'rose', 'sky', 'orange'];

function sanitizeTags(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of input) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, 24);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(clean);
    }
    if (result.length >= 12) break;
  }
  return result;
}

router.get('/', (_req, res) => {
  const rows = db
    .prepare('SELECT * FROM sites ORDER BY pinned DESC, sort_order ASC, id DESC')
    .all() as unknown as SiteRow[];
  res.json({ sites: rows.map(serializeSite) });
});

router.post('/', (req, res) => {
  let normalizedUrl: string;
  try {
    normalizedUrl = normalizeUrl(String(req.body?.url ?? ''));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : '网址格式无效' });
    return;
  }

  const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const title = (rawTitle || deriveTitleFromUrl(normalizedUrl)).slice(0, 80);
  const description =
    typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 240) : '';
  const categoryId =
    typeof req.body?.categoryId === 'number' && Number.isInteger(req.body.categoryId)
      ? req.body.categoryId
      : null;
  const tags = sanitizeTags(req.body?.tags);
  const iconType = VALID_ICON_TYPES.has(req.body?.iconType) ? req.body.iconType : 'auto';
  const iconValue =
    typeof req.body?.iconValue === 'string' ? req.body.iconValue.trim().slice(0, 500) : '';
  const accentColor =
    typeof req.body?.accentColor === 'string' && req.body.accentColor.trim()
      ? req.body.accentColor.trim()
      : 'indigo';
  const pinned = req.body?.pinned ? 1 : 0;
  const openInNewTab = req.body?.openInNewTab === false ? 0 : 1;
  const loginUsername =
    typeof req.body?.loginUsername === 'string'
      ? req.body.loginUsername.trim().slice(0, 160)
      : '';
  const loginPasswordRaw =
    typeof req.body?.loginPassword === 'string'
      ? req.body.loginPassword.slice(0, 512)
      : '';
  const loginPasswordEnc = loginPasswordRaw ? encryptSecret(loginPasswordRaw, DATA_DIR) : '';
  const autoCopyPassword =
    typeof req.body?.autoCopyPassword === 'boolean'
      ? req.body.autoCopyPassword
        ? 1
        : 0
      : loginPasswordRaw
        ? 1
        : 0;

  if (categoryId !== null) {
    const exists = db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId);
    if (!exists) {
      res.status(400).json({ error: '所选分组不存在' });
      return;
    }
  }

  const maxOrder = (
    db.prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM sites').get() as { m: number }
  ).m;

  const result = db
    .prepare(`
      INSERT INTO sites (
        title, url, description, category_id, tags,
        icon_type, icon_value, accent_color, pinned, open_in_new_tab, sort_order,
        login_username, login_password_enc, auto_copy_password
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      title,
      normalizedUrl,
      description,
      categoryId,
      JSON.stringify(tags),
      iconType,
      iconValue,
      accentColor,
      pinned,
      openInNewTab,
      maxOrder + 1,
      loginUsername,
      loginPasswordEnc,
      autoCopyPassword
    );

  const created = db
    .prepare('SELECT * FROM sites WHERE id = ?')
    .get(Number(result.lastInsertRowid)) as unknown as SiteRow;

  res.status(201).json({ site: serializeSite(created) });
});

router.post('/batch', (req, res) => {
  const lines = typeof req.body?.text === 'string' ? req.body.text.split(/\r?\n/) : [];
  const categoryId =
    typeof req.body?.categoryId === 'number' && Number.isInteger(req.body.categoryId)
      ? req.body.categoryId
      : null;
  const tags = sanitizeTags(req.body?.tags);

  if (categoryId !== null) {
    const exists = db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId);
    if (!exists) {
      res.status(400).json({ error: '所选分组不存在' });
      return;
    }
  }

  const existingRows = db.prepare('SELECT url FROM sites').all() as Array<{ url: string }>;
  const existingUrls = new Set(existingRows.map((r) => r.url.replace(/\/+$/, '').toLowerCase()));

  const maxOrderRow = db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM sites')
    .get() as { m: number };
  let nextOrder = maxOrderRow.m + 1;

  const insertStmt = db.prepare(`
    INSERT INTO sites (
      title, url, description, category_id, tags,
      icon_type, icon_value, accent_color, pinned, open_in_new_tab, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?)
  `);

  const createdIds: number[] = [];
  let skipped = 0;
  let invalid = 0;

  db.exec('BEGIN');
  try {
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;

      let customTitle = '';
      let rawUrl = line;

      // Support "Title | https://..." or "Title, https://..." or "Title https://..."
      const pipeSplit = line.split(/\s*\|\s*/);
      if (pipeSplit.length >= 2) {
        customTitle = pipeSplit[0].trim();
        rawUrl = pipeSplit[1].trim();
      } else {
        const spaceUrlMatch = line.match(/^(.+?)\s+(https?:\/\/\S+)$/i);
        if (spaceUrlMatch) {
          customTitle = spaceUrlMatch[1].trim();
          rawUrl = spaceUrlMatch[2].trim();
        }
      }

      let normalizedUrl: string;
      try {
        normalizedUrl = normalizeUrl(rawUrl);
      } catch {
        invalid += 1;
        continue;
      }

      const dedupeKey = normalizedUrl.replace(/\/+$/, '').toLowerCase();
      if (existingUrls.has(dedupeKey)) {
        skipped += 1;
        continue;
      }
      existingUrls.add(dedupeKey);

      const title = (customTitle || deriveTitleFromUrl(normalizedUrl)).slice(0, 80);
      const color = ACCENT_PALETTE[createdIds.length % ACCENT_PALETTE.length];

      const info = insertStmt.run(
        title,
        normalizedUrl,
        '',
        categoryId,
        JSON.stringify(tags),
        'auto',
        '',
        color,
        nextOrder++
      );
      createdIds.push(Number(info.lastInsertRowid));
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const createdSites = createdIds.map((id) => {
    const row = db.prepare('SELECT * FROM sites WHERE id = ?').get(id) as unknown as SiteRow;
    return serializeSite(row);
  });

  res.status(201).json({
    created: createdSites,
    skipped,
    invalid,
  });
});

router.post('/check-all', async (_req, res) => {
  const rows = db
    .prepare('SELECT id, url FROM sites ORDER BY id ASC')
    .all() as Array<{ id: number; url: string }>;

  const concurrency = 6;
  const queue = [...rows];
  const updateStmt = db.prepare(`
    UPDATE sites
    SET last_status = ?, last_latency_ms = ?, last_checked_at = datetime('now')
    WHERE id = ?
  `);

  async function worker() {
    while (queue.length > 0) {
      const item = queue.shift();
      if (!item) break;
      const check = await checkSiteHealth(item.url);
      updateStmt.run(check.status, check.latencyMs, item.id);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, rows.length) }, () => worker()));

  const updatedRows = db
    .prepare('SELECT * FROM sites ORDER BY pinned DESC, sort_order ASC, id DESC')
    .all() as unknown as SiteRow[];

  res.json({ sites: updatedRows.map(serializeSite) });
});

function updateSiteHandler(req: Parameters<Parameters<typeof router.put>[1]>[0], res: Parameters<Parameters<typeof router.put>[1]>[1]) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: '无效的站点 ID' });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM sites WHERE id = ?')
    .get(id) as unknown as SiteRow | undefined;
  if (!existing) {
    res.status(404).json({ error: '站点不存在' });
    return;
  }

  let normalizedUrl = existing.url;
  if (typeof req.body?.url === 'string') {
    try {
      normalizedUrl = normalizeUrl(req.body.url);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : '网址格式无效' });
      return;
    }
  }

  const title =
    typeof req.body?.title === 'string' && req.body.title.trim()
      ? req.body.title.trim().slice(0, 80)
      : existing.title;
  const description =
    typeof req.body?.description === 'string'
      ? req.body.description.trim().slice(0, 240)
      : existing.description;

  let categoryId = existing.category_id;
  if ('categoryId' in (req.body || {})) {
    if (req.body.categoryId === null) {
      categoryId = null;
    } else if (typeof req.body.categoryId === 'number' && Number.isInteger(req.body.categoryId)) {
      const exists = db.prepare('SELECT id FROM categories WHERE id = ?').get(req.body.categoryId);
      if (!exists) {
        res.status(400).json({ error: '所选分组不存在' });
        return;
      }
      categoryId = req.body.categoryId;
    }
  }

  const tagsJson =
    'tags' in (req.body || {}) ? JSON.stringify(sanitizeTags(req.body.tags)) : existing.tags;
  const iconType =
    typeof req.body?.iconType === 'string' && VALID_ICON_TYPES.has(req.body.iconType)
      ? req.body.iconType
      : existing.icon_type;
  const iconValue =
    typeof req.body?.iconValue === 'string'
      ? req.body.iconValue.trim().slice(0, 500)
      : existing.icon_value;
  const accentColor =
    typeof req.body?.accentColor === 'string' && req.body.accentColor.trim()
      ? req.body.accentColor.trim()
      : existing.accent_color;
  const pinned =
    typeof req.body?.pinned === 'boolean' ? (req.body.pinned ? 1 : 0) : existing.pinned;
  const openInNewTab =
    typeof req.body?.openInNewTab === 'boolean'
      ? req.body.openInNewTab
        ? 1
        : 0
      : existing.open_in_new_tab;
  const sortOrder =
    typeof req.body?.sortOrder === 'number' && Number.isFinite(req.body.sortOrder)
      ? Math.trunc(req.body.sortOrder)
      : existing.sort_order;
  const loginUsername =
    typeof req.body?.loginUsername === 'string'
      ? req.body.loginUsername.trim().slice(0, 160)
      : existing.login_username;
  const loginPasswordEnc =
    typeof req.body?.loginPassword === 'string'
      ? req.body.loginPassword
        ? encryptSecret(req.body.loginPassword.slice(0, 512), DATA_DIR)
        : ''
      : existing.login_password_enc;
  const autoCopyPassword =
    typeof req.body?.autoCopyPassword === 'boolean'
      ? req.body.autoCopyPassword
        ? 1
        : 0
      : existing.auto_copy_password;

  db.prepare(`
    UPDATE sites
    SET title = ?, url = ?, description = ?, category_id = ?, tags = ?,
        icon_type = ?, icon_value = ?, accent_color = ?, pinned = ?,
        open_in_new_tab = ?, sort_order = ?,
        login_username = ?, login_password_enc = ?, auto_copy_password = ?,
        updated_at = datetime('now')
    WHERE id = ?
  `).run(
    title,
    normalizedUrl,
    description,
    categoryId,
    tagsJson,
    iconType,
    iconValue,
    accentColor,
    pinned,
    openInNewTab,
    sortOrder,
    loginUsername,
    loginPasswordEnc,
    autoCopyPassword,
    id
  );

  const updated = db
    .prepare('SELECT * FROM sites WHERE id = ?')
    .get(id) as unknown as SiteRow;
  res.json({ site: serializeSite(updated) });
}

router.put('/:id', updateSiteHandler);
router.post('/:id', updateSiteHandler);

router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: '无效的站点 ID' });
    return;
  }

  const result = db.prepare('DELETE FROM sites WHERE id = ?').run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: '站点不存在' });
    return;
  }

  res.json({ ok: true });
});

router.post('/:id/visit', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: '无效的站点 ID' });
    return;
  }

  const result = db
    .prepare(
      "UPDATE sites SET visit_count = visit_count + 1, last_visited_at = datetime('now') WHERE id = ?"
    )
    .run(id);

  if (result.changes === 0) {
    res.status(404).json({ error: '站点不存在' });
    return;
  }

  const updated = db
    .prepare('SELECT * FROM sites WHERE id = ?')
    .get(id) as unknown as SiteRow;
  res.json({ site: serializeSite(updated) });
});

router.post('/:id/check', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: '无效的站点 ID' });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM sites WHERE id = ?')
    .get(id) as unknown as SiteRow | undefined;
  if (!existing) {
    res.status(404).json({ error: '站点不存在' });
    return;
  }

  const check = await checkSiteHealth(existing.url);
  db.prepare(`
    UPDATE sites
    SET last_status = ?, last_latency_ms = ?, last_checked_at = datetime('now')
    WHERE id = ?
  `).run(check.status, check.latencyMs, id);

  const updated = db
    .prepare('SELECT * FROM sites WHERE id = ?')
    .get(id) as unknown as SiteRow;
  res.json({ site: serializeSite(updated), httpStatus: check.httpStatus });
});

export default router;
