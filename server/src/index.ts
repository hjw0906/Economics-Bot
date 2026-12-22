import http from 'http';
import { env, requireMongoUri } from './config/env';
import { connectDatabase, disconnectDatabase, setStopping } from './database/connect';
import { logger, errorMeta } from './utils/logger';
import { createApp } from './api/app';
import { initAdminAccount } from './services/auth';
import { ensureDefaultGames } from './services/games';
import { getChatRewardSettings, getGamblingSettings, getSystemSettings } from './services/settings';
import { startScheduler, stopScheduler } from './services/scheduler';
import { startBot, stopBot } from './bot/client';

let server: http.Server | null = null;
let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`Shutdown requested (${signal})`);
  setStopping(true);
  stopScheduler();
  const forceExit = setTimeout(() => {
    logger.warn('Forced exit after shutdown timeout');
    process.exit(1);
  }, 12000);
  forceExit.unref();

  try {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    await stopBot();
    await disconnectDatabase();
  } catch (err) {
    logger.error('Error during shutdown', errorMeta(err));
  }
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection', errorMeta(reason));
});
process.on('uncaughtException', (err) => {
  logger.error('Uncaught exception', errorMeta(err));
});

async function main(): Promise<void> {
  const uri = requireMongoUri();
  await connectDatabase(uri);

  try {
    await initAdminAccount();
  } catch (err) {
    logger.error('Admin account initialization failed', errorMeta(err));
  }
  await ensureDefaultGames();
  // Ensure singleton settings documents exist with defaults.
  await Promise.all([getChatRewardSettings(), getGamblingSettings(), getSystemSettings()]);

  startScheduler();

  const app = createApp();
  server = app.listen(env.port, '0.0.0.0', () => {
    logger.info('Poke Economy server started', { port: env.port, env: env.nodeEnv });
  });

  // Start Discord bot in parallel; failures do not stop the web dashboard.
  void startBot().catch((err) => {
    logger.error('Discord bot failed to start; dashboard keeps running', errorMeta(err));
  });
}

main().catch((err) => {
  logger.error('Fatal startup error', errorMeta(err));
  process.exit(1);
});
