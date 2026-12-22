import { Router } from 'express';
import { withTransaction } from '../../database/transaction';
import { asyncHandler, getCtx } from '../http';
import { getSystemSettings } from '../../services/settings';
import { SystemSettingsModel } from '../../models/SystemSettings';
import { writeAdminLog } from '../../services/logs';
import { requireBoolean, requireInt } from '../../utils/number';

export const systemRouter = Router();

function systemSnapshot(s: {
  stockPriceChangeEnabled: boolean;
  stockUpdateIntervalMinutes: number;
  backupEnabled: boolean;
  backupIntervalHours: number;
  lastStockUpdateAt: Date | null;
  lastBackupAt: Date | null;
}) {
  return {
    stockPriceChangeEnabled: s.stockPriceChangeEnabled,
    stockUpdateIntervalMinutes: s.stockUpdateIntervalMinutes,
    backupEnabled: s.backupEnabled,
    backupIntervalHours: s.backupIntervalHours,
    lastStockUpdateAt: s.lastStockUpdateAt,
    lastBackupAt: s.lastBackupAt,
  };
}

systemRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const settings = await getSystemSettings();
    res.json(systemSnapshot(settings));
  }),
);

systemRouter.put(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = getCtx(res);
    const input = (req.body ?? {}) as Record<string, unknown>;
    const updated = await withTransaction(async (session) => {
      const current = await getSystemSettings();
      const before = systemSnapshot(current);
      const doc = await SystemSettingsModel.findOne({ key: 'global' }).session(session);
      if (!doc) throw new Error('System settings missing');
      if (input.stockPriceChangeEnabled !== undefined) {
        doc.stockPriceChangeEnabled = requireBoolean(input.stockPriceChangeEnabled, '가격 변동 활성화 여부');
      }
      if (input.stockUpdateIntervalMinutes !== undefined) {
        doc.stockUpdateIntervalMinutes = requireInt(input.stockUpdateIntervalMinutes, '가격 변동 주기(분)', 1, 1440);
      }
      if (input.backupEnabled !== undefined) {
        doc.backupEnabled = requireBoolean(input.backupEnabled, '자동 백업 활성화 여부');
      }
      if (input.backupIntervalHours !== undefined) {
        doc.backupIntervalHours = requireInt(input.backupIntervalHours, '자동 백업 주기(시간)', 1, 168);
      }
      await doc.save({ session });
      await writeAdminLog(
        {
          action: 'settings_update',
          category: 'admin',
          targetType: 'system_settings',
          targetId: 'global',
          targetLabel: '시스템 설정',
          before,
          after: systemSnapshot(doc),
          reason: '시스템 설정 변경',
          sessionId: ctx.sessionId,
          ip: ctx.ip,
        },
        session,
      );
      return doc;
    });
    res.json(systemSnapshot(updated));
  }),
);
