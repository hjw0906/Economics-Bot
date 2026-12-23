import { Router } from 'express';
import { asyncHandler, getCtx } from '../http';
import { listUsers, getUserDetail, adminAdjustBalance, adminAdjustInventory, getUserTransactions } from '../../services/users';
import { requireCsrf } from '../middleware/auth';
import { AppError, badRequest } from '../../utils/errors';

export const usersRouter = Router();

usersRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const { search, sort, order, page, limit } = req.query;
    const result = await listUsers({
      search: typeof search === 'string' ? search : undefined,
      sort: typeof sort === 'string' ? (sort as any) : undefined,
      order: order === 'asc' || order === 'desc' ? order : 'desc',
      page: Number(page ?? 1),
      limit: Number(limit ?? 20),
    });
    res.json(result);
  }),
);

usersRouter.get(
  '/:discordId',
  asyncHandler(async (req, res) => {
    const detail = await getUserDetail(req.params.discordId);
    res.json(detail);
  }),
);

usersRouter.get(
  '/:discordId/transactions',
  asyncHandler(async (req, res) => {
    const result = await getUserTransactions(req.params.discordId, Number(req.query.page ?? 1), Number(req.query.limit ?? 10));
    res.json(result);
  }),
);

usersRouter.post(
  '/:discordId/adjust',
  asyncHandler(async (req, res) => {
    const { type, amount, reason } = req.body ?? {};
    if (type !== 'grant' && type !== 'deduct') throw badRequest('type은 grant 또는 deduct 여야 합니다.');
    const result = await adminAdjustBalance({
      discordId: req.params.discordId,
      type,
      amount,
      reason,
      ctx: getCtx(res),
    });
    res.json(result);
  }),
);

usersRouter.post(
  '/:discordId/inventory/adjust',
  requireCsrf,
  asyncHandler(async (req, res) => {
    const { itemId, mode, quantity } = req.body ?? {};
    if (!itemId || typeof itemId !== 'string') throw badRequest('itemId가 필요합니다.');
    if (mode !== 'add' && mode !== 'remove') throw badRequest('mode는 add 또는 remove 여야 합니다.');
    const result = await adminAdjustInventory({
      discordId: req.params.discordId,
      itemId,
      mode,
      quantity,
      ctx: getCtx(res),
    });
    res.json(result);
  }),
);

usersRouter.all('*', (_req, _res, next) => next(new AppError(404, 'NOT_FOUND', 'API 경로를 찾을 수 없습니다.')));
