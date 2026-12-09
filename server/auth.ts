import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db, seedStarterDataIfEmpty } from './db.js';

export const SESSION_COOKIE_NAME = 'launchpad_session';

export interface AuthUser {
  id: number;
  username: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function hasAnyUser(): boolean {
  const row = db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number };
  return row.c > 0;
}

export function createSession(userId: number, rememberMe: boolean) {
  const defaultDays = Math.max(1, Number(process.env.SESSION_DAYS) || 7);
  const days = rememberMe ? 30 : defaultDays;
  const maxAgeMs = days * 24 * 60 * 60 * 1000;
  const expiresAt = new Date(Date.now() + maxAgeMs).toISOString();
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(token);

  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)'
  ).run(tokenHash, userId, expiresAt);

  return { token, expiresAt, maxAgeMs };
}

export function setSessionCookie(res: Response, token: string, maxAgeMs: number): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === 'true',
    path: '/',
    maxAge: maxAgeMs,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === 'true',
    path: '/',
  });
}

export function getSessionUser(req: Request): AuthUser | null {
  const token = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof token !== 'string' || token.length < 32) return null;

  const tokenHash = hashSessionToken(token);
  const row = db
    .prepare(`
      SELECT u.id, u.username, s.expires_at
      FROM sessions s
      INNER JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `)
    .get(tokenHash) as { id: number; username: string; expires_at: string } | undefined;

  if (!row) return null;

  if (Date.parse(row.expires_at) <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  return { id: row.id, username: row.username };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const user = getSessionUser(req);
  if (!user) {
    res.status(401).json({ error: '需要登录才能访问该资源' });
    return;
  }
  req.user = user;
  next();
}

export function purgeExpiredSessions(): void {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
}

export function bootstrapAdminFromEnv(): void {
  if (hasAnyUser()) return;
  const envUser = process.env.ADMIN_USERNAME?.trim();
  const envPass = process.env.ADMIN_PASSWORD;
  if (!envUser || !envPass || envPass.length < 6) return;

  db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)').run(
    envUser,
    hashPassword(envPass)
  );
  seedStarterDataIfEmpty();
  console.log(`[Launchpad] 已通过环境变量初始化管理员账号: ${envUser}`);
}

// Simple in-memory login rate limiter (10 failed attempts / 15 min per IP)
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX_ATTEMPTS = 10;
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

export function checkLoginRateLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.delete(ip);
    return { allowed: true };
  }
  if (entry.count >= RATE_MAX_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSec: Math.ceil((entry.resetAt - now) / 1000),
    };
  }
  return { allowed: true };
}

export function recordFailedLogin(ip: string): void {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

export function clearFailedLogin(ip: string): void {
  loginAttempts.delete(ip);
}
