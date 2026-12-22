import { env } from '../config/env';
import { getSystemSettings } from './settings';
import { tickStockPrices } from './stocks';
import { createBackup } from './backups';
import { logger, errorMeta } from '../utils/logger';

let timer: NodeJS.Timeout | null = null;
let running = false;
let bootedAt = Date.now();
const CHECK_INTERVAL_MS = 30 * 1000;

async function runDueJobs(source: 'boot' | 'timer'): Promise<void> {
  if (running) return;
  running = true;
  try {
    const settings = await getSystemSettings();
    const now = Date.now();

    // Stock price tick
    if (settings.stockPriceChangeEnabled) {
      const intervalMs = settings.stockUpdateIntervalMinutes * 60 * 1000;
      const last = settings.lastStockUpdateAt ? settings.lastStockUpdateAt.getTime() : 0;
      if (last === 0 || now - last >= intervalMs) {
        const result = await tickStockPrices();
        if (result.updated > 0) logger.info('Stock prices updated', { updated: result.updated });
      }
    }

    // Periodic backup
    if (settings.backupEnabled) {
      const intervalMs = settings.backupIntervalHours * 60 * 60 * 1000;
      const reference = settings.lastBackupAt ? settings.lastBackupAt.getTime() : bootedAt;
      if (now - reference >= intervalMs) {
        await createBackup({ label: 'auto', createdBy: null });
      }
    }
  } catch (err) {
    logger.error('Scheduler run failed', { source, ...errorMeta(err) });
  } finally {
    running = false;
  }
}

export function startScheduler(): void {
  if (env.disableWorkers) {
    logger.info('Background workers are disabled (DISABLE_WORKERS=true)');
    return;
  }
  bootedAt = Date.now();
  timer = setInterval(() => {
    void runDueJobs('timer');
  }, CHECK_INTERVAL_MS);
  // First check shortly after boot so overdue stock ticks run quickly.
  setTimeout(() => {
    void runDueJobs('boot');
  }, 5000);
  logger.info('Scheduler started');
}

export function stopScheduler(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

/** Exposed for tests and manual checks. */
export async function runScheduledJobsNow(): Promise<void> {
  await runDueJobs('timer');
}
