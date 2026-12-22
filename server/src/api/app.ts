import express, { type Express } from 'express';
import cookieParser from 'cookie-parser';
import fs from 'fs';
import path from 'path';
import { env } from '../config/env';
import { isDatabaseConnected } from '../database/connect';
import { getBotStatus } from '../bot/client';
import { apiLimiter, requireAdmin, requireCsrf } from './middleware/auth';
import { apiNotFound, errorHandler } from './middleware/error';
import { authRouter } from './routes/auth';
import { dashboardRouter } from './routes/dashboard';
import { usersRouter } from './routes/users';
import { chatRewardRouter } from './routes/chatReward';
import { stocksRouter } from './routes/stocks';
import { shopRouter } from './routes/shop';
import { gamesRouter } from './routes/games';
import { gamblingRouter } from './routes/gambling';
import { logsRouter } from './routes/logs';
import { backupsRouter } from './routes/backups';
import { systemRouter } from './routes/system';
import { discordRouter } from './routes/discord';

export function createApp(): Express {
  const app = express();
  if (env.trustProxy) app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self' data:; frame-ancestors 'none'",
    );
    next();
  });

  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  // Health check (public, no sensitive data).
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      time: new Date().toISOString(),
      database: isDatabaseConnected() ? 'connected' : 'disconnected',
      bot: getBotStatus(),
    });
  });

  app.use('/api', apiLimiter);

  // Public auth endpoints (login is rate limited inside the router).
  app.use('/api/auth', authRouter);

  // Every other admin API requires a valid session; mutations also require the CSRF header.
  app.use('/api/dashboard', requireAdmin, dashboardRouter);
  app.use('/api/users', requireAdmin, usersRouter);
  app.use('/api/chat-reward', requireAdmin, requireCsrf, chatRewardRouter);
  app.use('/api/stocks', requireAdmin, requireCsrf, stocksRouter);
  app.use('/api/shop-items', requireAdmin, requireCsrf, shopRouter);
  app.use('/api/games', requireAdmin, requireCsrf, gamesRouter);
  app.use('/api/gambling', requireAdmin, requireCsrf, gamblingRouter);
  app.use('/api/logs', requireAdmin, logsRouter);
  app.use('/api/backups', requireAdmin, requireCsrf, backupsRouter);
  app.use('/api/system-settings', requireAdmin, requireCsrf, systemRouter);
  app.use('/api/discord', requireAdmin, discordRouter);

  app.use('/api', apiNotFound);
  app.use('/api', errorHandler);

  // Serve the statically exported Next.js dashboard from the same service.
  const webDir = path.resolve(env.webDir);
  const indexFile = path.join(webDir, 'index.html');
  if (fs.existsSync(webDir)) {
    app.use(express.static(webDir, { index: 'index.html', maxAge: '1h' }));
    app.get('*', (req, res) => {
      const reqPath = decodeURIComponent(req.path);
      const safeRelative = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '');
      const candidates = [
        path.join(webDir, `${safeRelative}.html`),
        path.join(webDir, safeRelative, 'index.html'),
        path.join(webDir, '404.html'),
        indexFile,
      ];
      for (const candidate of candidates) {
        const resolved = path.resolve(candidate);
        if (!resolved.startsWith(webDir)) continue;
        if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
          if (resolved.endsWith('404.html')) {
            res.status(404).sendFile(resolved);
          } else {
            res.sendFile(resolved);
          }
          return;
        }
      }
      res.status(404).send('Not found');
    });
  } else {
    app.get('/', (_req, res) => {
      res
        .status(200)
        .type('text/plain')
        .send('Poke Economy API is running. The web dashboard build (web/out) was not found.');
    });
  }

  // Non-API errors
  app.use(errorHandler);

  return app;
}
