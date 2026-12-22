import zlib from 'zlib';
import mongoose from 'mongoose';
import { BackupModel } from '../models/Backup';
import { SystemSettingsModel } from '../models/SystemSettings';
import { COLLECTIONS } from '../config/constants';
import { writeAdminLog } from './logs';
import { AppError, badRequest, notFound } from '../utils/errors';
import { logger, errorMeta } from '../utils/logger';

// Admin logs, sessions, the admin account (credentials) and backups themselves are excluded
// to keep the backup small, safe and non-recursive.
const BACKUP_COLLECTIONS: string[] = [
  COLLECTIONS.users,
  COLLECTIONS.transactions,
  COLLECTIONS.stocks,
  COLLECTIONS.stockHoldings,
  COLLECTIONS.stockPriceHistory,
  COLLECTIONS.shopItems,
  COLLECTIONS.inventories,
  COLLECTIONS.purchaseHistory,
  COLLECTIONS.games,
  COLLECTIONS.gameHistory,
  COLLECTIONS.gamblingSettings,
  COLLECTIONS.chatRewardSettings,
  COLLECTIONS.systemSettings,
];

const MAX_BACKUPS = 7;
const MAX_PAYLOAD_BYTES = 14 * 1024 * 1024; // stay under MongoDB's 16MB document limit

export async function createBackup(params: { label: string; createdBy: string | null }) {
  const db = mongoose.connection.db;
  if (!db) throw new AppError(503, 'DB_UNAVAILABLE', '데이터베이스에 연결되어 있지 않습니다.');
  const snapshot: Record<string, unknown[]> = {};
  const collections: Array<{ name: string; count: number }> = [];
  for (const name of BACKUP_COLLECTIONS) {
    const docs = await db.collection(name).find({}).toArray();
    snapshot[name] = docs;
    collections.push({ name, count: docs.length });
  }
  const json = JSON.stringify({ version: 1, createdAt: new Date().toISOString(), collections: snapshot });
  const gz = zlib.gzipSync(Buffer.from(json, 'utf8'));
  if (gz.length > MAX_PAYLOAD_BYTES) {
    throw badRequest('백업 데이터가 너무 커서 저장할 수 없습니다(14MB 제한). MongoDB Atlas 자체 백업을 사용하세요.');
  }
  const backup = await BackupModel.create({
    label: params.label,
    collections,
    sizeBytes: gz.length,
    payload: gz,
    createdBy: params.createdBy,
    createdAt: new Date(),
  });
  await SystemSettingsModel.updateOne({ key: 'global' }, { $set: { lastBackupAt: new Date() } });

  // Keep only the newest MAX_BACKUPS snapshots.
  const old = await BackupModel.find({}).sort({ createdAt: -1 }).skip(MAX_BACKUPS).select('_id').lean();
  if (old.length > 0) {
    await BackupModel.deleteMany({ _id: { $in: old.map((o) => o._id) } });
  }
  await writeAdminLog({
    action: 'backup_create',
    category: params.createdBy ? 'admin' : 'system',
    actor: params.createdBy ? 'admin' : 'system',
    targetType: 'backup',
    targetId: backup._id.toString(),
    targetLabel: params.label,
    before: null,
    after: { collections, sizeBytes: gz.length },
    reason: params.createdBy ? '수동 백업 생성' : '정기 자동 백업',
    sessionId: params.createdBy,
  });
  logger.info('Backup created', { id: backup._id.toString(), sizeBytes: gz.length });
  return backup;
}

export async function listBackups() {
  const rows = await BackupModel.find({}).sort({ createdAt: -1 }).select('-payload').lean();
  return rows.map((b) => ({
    id: String(b._id),
    label: b.label,
    collections: b.collections,
    sizeBytes: b.sizeBytes,
    createdBy: b.createdBy,
    createdAt: b.createdAt,
  }));
}

export async function downloadBackup(id: string) {
  if (!mongoose.Types.ObjectId.isValid(id)) throw badRequest('잘못된 백업 ID입니다.');
  const backup = await BackupModel.findById(id);
  if (!backup) throw notFound('백업을 찾을 수 없습니다.');
  const json = zlib.gunzipSync(backup.payload).toString('utf8');
  return { filename: `poke-backup-${backup.createdAt.toISOString().replace(/[:.]/g, '-')}.json`, json };
}

export async function deleteBackup(id: string, ctx: { sessionId: string | null; ip?: string | null }) {
  if (!mongoose.Types.ObjectId.isValid(id)) throw badRequest('잘못된 백업 ID입니다.');
  const backup = await BackupModel.findById(id).select('-payload');
  if (!backup) throw notFound('백업을 찾을 수 없습니다.');
  await BackupModel.deleteOne({ _id: backup._id });
  await writeAdminLog({
    action: 'backup_delete',
    category: 'admin',
    targetType: 'backup',
    targetId: id,
    targetLabel: backup.label,
    before: { id, label: backup.label, createdAt: backup.createdAt },
    after: null,
    reason: '백업 삭제',
    sessionId: ctx.sessionId,
    ip: ctx.ip,
  });
  logger.info('Backup deleted', { id });
}

export async function getBackupStatus() {
  const latest = await BackupModel.findOne({}).sort({ createdAt: -1 }).select('createdAt label sizeBytes').lean();
  const count = await BackupModel.countDocuments({});
  return {
    count,
    latestAt: latest?.createdAt ?? null,
    latestLabel: latest?.label ?? null,
    latestSizeBytes: latest?.sizeBytes ?? null,
  };
}

export function backupErrorMeta(err: unknown) {
  return errorMeta(err);
}
