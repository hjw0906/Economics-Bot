import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';

// Load .env from the working directory and from the repository root / server dir.
const candidates = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(__dirname, '../../../.env'),
  path.resolve(__dirname, '../../.env'),
];
for (const file of candidates) {
  if (fs.existsSync(file)) {
    dotenv.config({ path: file });
    break;
  }
}

function readInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function readBool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.toLowerCase());
}

const nodeEnv = process.env.NODE_ENV || 'development';

export const env = {
  nodeEnv,
  isProduction: nodeEnv === 'production',
  port: readInt('PORT', 3000),
  mongodbUri: process.env.MONGODB_URI || '',
  discordToken: process.env.DISCORD_TOKEN || '',
  discordClientId: process.env.DISCORD_CLIENT_ID || '',
  discordGuildId: process.env.DISCORD_GUILD_ID || '',
  adminUsername: process.env.ADMIN_USERNAME || '',
  adminPasswordHash: process.env.ADMIN_PASSWORD_HASH || '',
  sessionTtlHours: readInt('SESSION_TTL_HOURS', 12),
  cookieSecure: readBool('COOKIE_SECURE', nodeEnv === 'production'),
  trustProxy: readBool('TRUST_PROXY', true),
  webDir: process.env.WEB_DIR || path.resolve(__dirname, '../../../web/out'),
  logLevel: process.env.LOG_LEVEL || 'info',
  backupIntervalHours: readInt('BACKUP_INTERVAL_HOURS', 24),
  // Local tests can disable background workers.
  disableWorkers: readBool('DISABLE_WORKERS', false),
};

export function requireMongoUri(): string {
  if (!env.mongodbUri) {
    throw new Error('MONGODB_URI is not set. Set it in the environment or .env file.');
  }
  return env.mongodbUri;
}
