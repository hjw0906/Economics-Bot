import { Router } from 'express';
import { asyncHandler, getCtx } from '../http';
import { listBackups, createBackup, downloadBackup, deleteBackup } from '../../services/backups';

export const backupsRouter = Router();

backupsRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const items = await listBackups();
    res.json({ items });
  }),
);

backupsRouter.post(
  '/',
  asyncHandler(async (_req, res) => {
    const session = res.locals.adminSession!;
    const backup = await createBackup({ label: 'manual', createdBy: session.sessionId });
    res.status(201).json({
      id: backup._id.toString(),
      label: backup.label,
      collections: backup.collections,
      sizeBytes: backup.sizeBytes,
      createdAt: backup.createdAt,
    });
  }),
);

backupsRouter.get(
  '/:id/download',
  asyncHandler(async (req, res) => {
    const { filename, json } = await downloadBackup(req.params.id);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(json);
  }),
);

backupsRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const ctx = getCtx(res);
    await deleteBackup(req.params.id, ctx);
    res.json({ ok: true });
  }),
);
