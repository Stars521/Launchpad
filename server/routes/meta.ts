import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { db } from '../db.js';
import { fetchFaviconBytes, fetchSiteMetadata, normalizeUrl } from '../utils/fetchMeta.js';

const router = Router();
router.use(requireAuth);

const FAVICON_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

router.post('/fetch', async (req, res) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
  if (!rawUrl.trim()) {
    res.status(400).json({ error: '请输入网址' });
    return;
  }

  try {
    const meta = await fetchSiteMetadata(rawUrl);
    res.json({ meta });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : '无法解析该网址',
    });
  }
});

router.get('/favicon', async (req, res) => {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
  const explicitIcon = typeof req.query.icon === 'string' ? req.query.icon : '';

  if (!rawUrl) {
    res.status(400).end();
    return;
  }

  let normalized: string;
  try {
    normalized = normalizeUrl(rawUrl);
  } catch {
    res.status(400).end();
    return;
  }

  const cacheKey = `${new URL(normalized).origin}|${explicitIcon}`;
  const cached = db
    .prepare('SELECT content_type, data, fetched_at FROM favicon_cache WHERE cache_key = ?')
    .get(cacheKey) as
    | { content_type: string; data: Uint8Array; fetched_at: string }
    | undefined;

  if (cached) {
    const fetchedMs = Date.parse(`${cached.fetched_at}Z`);
    if (!Number.isNaN(fetchedMs) && Date.now() - fetchedMs < FAVICON_CACHE_TTL_MS) {
      res.setHeader('Content-Type', cached.content_type);
      res.setHeader('Cache-Control', 'private, max-age=86400');
      res.send(Buffer.from(cached.data));
      return;
    }
  }

  const fetched = await fetchFaviconBytes(normalized, explicitIcon || undefined);
  if (!fetched) {
    res.status(404).end();
    return;
  }

  db.prepare(`
    INSERT INTO favicon_cache (cache_key, content_type, data, fetched_at)
    VALUES (?, ?, ?, datetime('now'))
    ON CONFLICT(cache_key) DO UPDATE SET
      content_type = excluded.content_type,
      data = excluded.data,
      fetched_at = datetime('now')
  `).run(cacheKey, fetched.contentType, fetched.data);

  res.setHeader('Content-Type', fetched.contentType);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.send(fetched.data);
});

export default router;
