import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { encryptSecret } from '../crypto.js';
import { DATA_DIR, db, serializeCategory, serializeSite, type CategoryRow, type SiteRow } from '../db.js';
import { deriveTitleFromUrl, normalizeUrl } from '../utils/fetchMeta.js';

const router = Router();
router.use(requireAuth);

router.get('/export', (req, res) => {
  const includeSecrets = req.query.includeSecrets === '1' || req.query.includeSecrets === 'true';
  const categories = (
    db.prepare('SELECT * FROM categories ORDER BY sort_order ASC, id ASC').all() as unknown as CategoryRow[]
  ).map(serializeCategory);

  const sites = (
    db
      .prepare('SELECT * FROM sites ORDER BY pinned DESC, sort_order ASC, id ASC')
      .all() as unknown as SiteRow[]
  ).map(serializeSite);

  const categoryNameById = new Map(categories.map((c) => [c.id, c.name]));

  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    categories: categories.map((c) => ({
      name: c.name,
      icon: c.icon,
      color: c.color,
      sortOrder: c.sortOrder,
    })),
    sites: sites.map((s) => ({
      title: s.title,
      url: s.url,
      description: s.description,
      categoryName: s.categoryId ? categoryNameById.get(s.categoryId) || null : null,
      tags: s.tags,
      iconType: s.iconType,
      iconValue: s.iconValue,
      accentColor: s.accentColor,
      pinned: s.pinned,
      openInNewTab: s.openInNewTab,
      sortOrder: s.sortOrder,
      ...(includeSecrets
        ? {
            loginUsername: s.loginUsername,
            loginPassword: s.loginPassword,
            autoCopyPassword: s.autoCopyPassword,
          }
        : {}),
    })),
  };

  res.json(payload);
});

router.post('/import', (req, res) => {
  const mode = req.body?.mode === 'replace' ? 'replace' : 'merge';
  const data = req.body?.data;

  if (!data || typeof data !== 'object' || !Array.isArray(data.sites)) {
    res.status(400).json({ error: '导入文件格式不正确，缺少 sites 数组' });
    return;
  }

  const incomingCategories = Array.isArray(data.categories) ? data.categories : [];
  const incomingSites = data.sites as Array<Record<string, unknown>>;

  let categoriesImported = 0;
  let sitesImported = 0;
  let skipped = 0;

  db.exec('BEGIN');
  try {
    if (mode === 'replace') {
      db.prepare('DELETE FROM sites').run();
      db.prepare('DELETE FROM categories').run();
    }

    const existingCats = db
      .prepare('SELECT id, name FROM categories')
      .all() as Array<{ id: number; name: string }>;
    const catIdByName = new Map(existingCats.map((c) => [c.name.toLowerCase(), c.id]));

    let catSort = (
      db.prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM categories').get() as { m: number }
    ).m + 1;

    const insertCat = db.prepare(
      'INSERT INTO categories (name, icon, color, sort_order) VALUES (?, ?, ?, ?)'
    );

    for (const rawCat of incomingCategories) {
      if (!rawCat || typeof rawCat !== 'object') continue;
      const name = typeof rawCat.name === 'string' ? rawCat.name.trim().slice(0, 40) : '';
      if (!name) continue;
      const key = name.toLowerCase();
      if (catIdByName.has(key)) continue;

      const icon = typeof rawCat.icon === 'string' && rawCat.icon.trim() ? rawCat.icon.trim() : 'folder';
      const color = typeof rawCat.color === 'string' && rawCat.color.trim() ? rawCat.color.trim() : 'indigo';
      const sortOrder = typeof rawCat.sortOrder === 'number' ? Math.trunc(rawCat.sortOrder) : catSort++;

      const resCat = insertCat.run(name, icon, color, sortOrder);
      catIdByName.set(key, Number(resCat.lastInsertRowid));
      categoriesImported += 1;
    }

    const existingSites = db.prepare('SELECT url FROM sites').all() as Array<{ url: string }>;
    const existingUrlKeys = new Set(
      existingSites.map((s) => s.url.replace(/\/+$/, '').toLowerCase())
    );

    let siteSort = (
      db.prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM sites').get() as { m: number }
    ).m + 1;

    const insertSite = db.prepare(`
      INSERT INTO sites (
        title, url, description, category_id, tags,
        icon_type, icon_value, accent_color, pinned, open_in_new_tab, sort_order,
        login_username, login_password_enc, auto_copy_password
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const validIcons = new Set(['auto', 'lucide', 'monogram', 'custom']);

    for (const rawSite of incomingSites) {
      if (!rawSite || typeof rawSite !== 'object' || typeof rawSite.url !== 'string') {
        skipped += 1;
        continue;
      }

      let normalizedUrl: string;
      try {
        normalizedUrl = normalizeUrl(rawSite.url);
      } catch {
        skipped += 1;
        continue;
      }

      const urlKey = normalizedUrl.replace(/\/+$/, '').toLowerCase();
      if (existingUrlKeys.has(urlKey)) {
        skipped += 1;
        continue;
      }
      existingUrlKeys.add(urlKey);

      let categoryId: number | null = null;
      if (typeof rawSite.categoryName === 'string' && rawSite.categoryName.trim()) {
        const key = rawSite.categoryName.trim().toLowerCase();
        if (catIdByName.has(key)) {
          categoryId = catIdByName.get(key)!;
        } else {
          const info = insertCat.run(rawSite.categoryName.trim().slice(0, 40), 'folder', 'indigo', catSort++);
          categoryId = Number(info.lastInsertRowid);
          catIdByName.set(key, categoryId);
          categoriesImported += 1;
        }
      }

      const title =
        typeof rawSite.title === 'string' && rawSite.title.trim()
          ? rawSite.title.trim().slice(0, 80)
          : deriveTitleFromUrl(normalizedUrl);
      const description =
        typeof rawSite.description === 'string' ? rawSite.description.trim().slice(0, 240) : '';
      const tags = Array.isArray(rawSite.tags)
        ? rawSite.tags
            .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
            .map((t) => t.trim().slice(0, 24))
            .slice(0, 12)
        : [];
      const iconType =
        typeof rawSite.iconType === 'string' && validIcons.has(rawSite.iconType)
          ? rawSite.iconType
          : 'auto';
      const iconValue =
        typeof rawSite.iconValue === 'string' ? rawSite.iconValue.trim().slice(0, 500) : '';
      const accentColor =
        typeof rawSite.accentColor === 'string' && rawSite.accentColor.trim()
          ? rawSite.accentColor.trim()
          : 'indigo';
      const pinned = rawSite.pinned ? 1 : 0;
      const openInNewTab = rawSite.openInNewTab === false ? 0 : 1;
      const sortOrder =
        typeof rawSite.sortOrder === 'number' ? Math.trunc(rawSite.sortOrder) : siteSort++;
      const loginUsername =
        typeof rawSite.loginUsername === 'string' ? rawSite.loginUsername.trim().slice(0, 160) : '';
      const loginPasswordRaw =
        typeof rawSite.loginPassword === 'string' ? rawSite.loginPassword.slice(0, 512) : '';
      const loginPasswordEnc = loginPasswordRaw
        ? encryptSecret(loginPasswordRaw, DATA_DIR)
        : '';
      const autoCopyPassword =
        typeof rawSite.autoCopyPassword === 'boolean'
          ? rawSite.autoCopyPassword
            ? 1
            : 0
          : loginPasswordRaw
            ? 1
            : 0;

      insertSite.run(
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
        sortOrder,
        loginUsername,
        loginPasswordEnc,
        autoCopyPassword
      );
      sitesImported += 1;
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err instanceof Error ? err.message : '导入失败' });
    return;
  }

  res.json({
    ok: true,
    categoriesImported,
    sitesImported,
    skipped,
  });
});

export default router;
