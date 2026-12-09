import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { db, serializeCategory, type CategoryRow } from '../db.js';

const router = Router();
router.use(requireAuth);

router.get('/', (_req, res) => {
  const rows = db
    .prepare('SELECT * FROM categories ORDER BY sort_order ASC, id ASC')
    .all() as unknown as CategoryRow[];
  res.json({ categories: rows.map(serializeCategory) });
});

router.post('/', (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const icon = typeof req.body?.icon === 'string' && req.body.icon.trim() ? req.body.icon.trim() : 'folder';
  const color = typeof req.body?.color === 'string' && req.body.color.trim() ? req.body.color.trim() : 'indigo';

  if (!name || name.length > 40) {
    res.status(400).json({ error: '分组名称不能为空且不能超过 40 个字符' });
    return;
  }

  const maxOrder = (
    db.prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM categories').get() as { m: number }
  ).m;

  const result = db
    .prepare('INSERT INTO categories (name, icon, color, sort_order) VALUES (?, ?, ?, ?)')
    .run(name, icon, color, maxOrder + 1);

  const created = db
    .prepare('SELECT * FROM categories WHERE id = ?')
    .get(Number(result.lastInsertRowid)) as unknown as CategoryRow;

  res.status(201).json({ category: serializeCategory(created) });
});

function updateCategoryHandler(
  req: Parameters<Parameters<typeof router.put>[1]>[0],
  res: Parameters<Parameters<typeof router.put>[1]>[1]
) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: '无效的分组 ID' });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM categories WHERE id = ?')
    .get(id) as unknown as CategoryRow | undefined;

  if (!existing) {
    res.status(404).json({ error: '分组不存在' });
    return;
  }

  const name =
    typeof req.body?.name === 'string' ? req.body.name.trim() : existing.name;
  const icon =
    typeof req.body?.icon === 'string' && req.body.icon.trim()
      ? req.body.icon.trim()
      : existing.icon;
  const color =
    typeof req.body?.color === 'string' && req.body.color.trim()
      ? req.body.color.trim()
      : existing.color;
  const sortOrder =
    typeof req.body?.sortOrder === 'number' && Number.isFinite(req.body.sortOrder)
      ? Math.trunc(req.body.sortOrder)
      : existing.sort_order;

  if (!name || name.length > 40) {
    res.status(400).json({ error: '分组名称不能为空且不能超过 40 个字符' });
    return;
  }

  db.prepare('UPDATE categories SET name = ?, icon = ?, color = ?, sort_order = ? WHERE id = ?').run(
    name,
    icon,
    color,
    sortOrder,
    id
  );

  const updated = db
    .prepare('SELECT * FROM categories WHERE id = ?')
    .get(id) as unknown as CategoryRow;

  res.json({ category: serializeCategory(updated) });
}

router.put('/:id', updateCategoryHandler);
router.post('/:id', updateCategoryHandler);

router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: '无效的分组 ID' });
    return;
  }

  const result = db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: '分组不存在' });
    return;
  }

  res.json({ ok: true });
});

export default router;
