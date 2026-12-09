import { Router } from 'express';
import {
  checkLoginRateLimit,
  clearFailedLogin,
  clearSessionCookie,
  createSession,
  getClientIp,
  getSessionUser,
  hasAnyUser,
  hashPassword,
  hashSessionToken,
  recordFailedLogin,
  requireAuth,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  verifyPassword,
} from '../auth.js';
import { db, seedStarterDataIfEmpty } from '../db.js';

const router = Router();

router.get('/status', (req, res) => {
  const initialized = hasAnyUser();
  const user = initialized ? getSessionUser(req) : null;
  res.json({
    initialized,
    authenticated: Boolean(user),
    user,
  });
});

router.post('/setup', (req, res) => {
  if (hasAnyUser()) {
    res.status(403).json({ error: '管理员账号已初始化，请直接登录' });
    return;
  }

  const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const username = rawUsername || 'admin';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (username.length < 2 || username.length > 32) {
    res.status(400).json({ error: '用户名长度需在 2 到 32 个字符之间' });
    return;
  }
  if (password.length < 6 || password.length > 128) {
    res.status(400).json({ error: '密码长度至少为 6 位' });
    return;
  }

  const passwordHash = hashPassword(password);
  const result = db
    .prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)')
    .run(username, passwordHash);

  const userId = Number(result.lastInsertRowid);
  seedStarterDataIfEmpty();

  const session = createSession(userId, true);
  setSessionCookie(res, session.token, session.maxAgeMs);

  res.status(201).json({
    user: { id: userId, username },
  });
});

router.post('/login', (req, res) => {
  if (!hasAnyUser()) {
    res.status(400).json({ error: '请先初始化管理员账号' });
    return;
  }

  const ip = getClientIp(req);
  const rate = checkLoginRateLimit(ip);
  if (!rate.allowed) {
    res.status(429).json({
      error: `登录尝试过于频繁，请在 ${rate.retryAfterSec} 秒后再试`,
    });
    return;
  }

  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const rememberMe = Boolean(req.body?.rememberMe);

  const user = (
    username
      ? db
          .prepare('SELECT id, username, password_hash FROM users WHERE username = ?')
          .get(username)
      : db
          .prepare('SELECT id, username, password_hash FROM users ORDER BY id ASC LIMIT 1')
          .get()
  ) as { id: number; username: string; password_hash: string } | undefined;

  if (!user || !verifyPassword(password, user.password_hash)) {
    recordFailedLogin(ip);
    res.status(401).json({ error: username ? '用户名或密码错误' : '密码错误' });
    return;
  }

  clearFailedLogin(ip);
  const session = createSession(user.id, rememberMe);
  setSessionCookie(res, session.token, session.maxAgeMs);

  res.json({
    user: { id: user.id, username: user.username },
  });
});

router.post('/logout', (req, res) => {
  const token = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof token === 'string' && token.length >= 32) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashSessionToken(token));
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.post('/logout-all', requireAuth, (req, res) => {
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(req.user!.id);
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.post('/change-password', requireAuth, (req, res) => {
  const currentPassword =
    typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword =
    typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (newPassword.length < 6 || newPassword.length > 128) {
    res.status(400).json({ error: '新密码长度至少为 6 位' });
    return;
  }

  const row = db
    .prepare('SELECT id, password_hash FROM users WHERE id = ?')
    .get(req.user!.id) as { id: number; password_hash: string } | undefined;

  if (!row || !verifyPassword(currentPassword, row.password_hash)) {
    res.status(400).json({ error: '当前密码不正确' });
    return;
  }

  const nextHash = hashPassword(newPassword);
  db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(
    nextHash,
    row.id
  );

  // Revoke old sessions and issue a fresh session for the current browser
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.id);
  const session = createSession(row.id, true);
  setSessionCookie(res, session.token, session.maxAgeMs);

  res.json({ ok: true });
});

export default router;
