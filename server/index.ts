import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import { bootstrapAdminFromEnv, purgeExpiredSessions } from './auth.js';
import { checkpointWal, db, DB_PATH } from './db.js';
import authRoutes from './routes/auth.js';
import backupRoutes from './routes/backup.js';
import categoryRoutes from './routes/categories.js';
import metaRoutes from './routes/meta.js';
import siteRoutes from './routes/sites.js';

try {
  process.loadEnvFile(path.resolve(process.cwd(), '.env'));
} catch {
  // .env is optional
}

bootstrapAdminFromEnv();
purgeExpiredSessions();
checkpointWal('TRUNCATE');
setInterval(purgeExpiredSessions, 60 * 60 * 1000).unref();
setInterval(() => checkpointWal('PASSIVE'), 30 * 60 * 1000).unref();

const app = express();
app.set('trust proxy', 1);

// Security headers (also prevent search engine indexing of personal launchpad)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
});

app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());

// Log API 4xx/5xx responses (without logging bodies, cookies, or secrets)
app.use('/api', (req, res, next) => {
  res.on('finish', () => {
    if (res.statusCode >= 400) {
      console.warn(`[Launchpad API] ${req.method} ${req.originalUrl} -> ${res.statusCode}`);
    }
  });
  next();
});

// Minimal public health probe for Docker/reverse proxy
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// API routes (all data routes enforce requireAuth)
app.use('/api/auth', authRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/sites', siteRoutes);
app.use('/api/meta', metaRoutes);
app.use('/api/backup', backupRoutes);

// Block unknown /api routes with clean JSON 404
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

// Serve built frontend static assets
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(
    express.static(distDir, {
      index: false,
      maxAge: '7d',
    })
  );

  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

// Global error handler
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    console.error('[Launchpad Error]', err);
    res.status(500).json({ error: '服务器内部错误' });
  }
);

const PORT = Number(process.env.PORT) || 3100;
const HOST = process.env.HOST || '0.0.0.0';

const server = app.listen(PORT, HOST, () => {
  console.log(`[Launchpad] Server running on http://${HOST}:${PORT}`);
  console.log(`[Launchpad] SQLite database: ${DB_PATH}`);
});

function shutdown(signal: string) {
  console.log(`[Launchpad] Received ${signal}, flushing database and shutting down...`);
  server.close(() => {
    checkpointWal('TRUNCATE');
    try {
      db.close();
    } catch {
      // ignore
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
