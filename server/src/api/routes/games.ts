import { Router } from 'express';
import { asyncHandler, getCtx } from '../http';
import {
  getGameStats,
  createGame,
  updateGame,
  deleteGame,
  gameSnapshot,
  listGameHistory,
} from '../../services/games';

export const gamesRouter = Router();

gamesRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const stats = await getGameStats();
    res.json(stats);
  }),
);

gamesRouter.get(
  '/history',
  asyncHandler(async (req, res) => {
    const gameId = typeof req.query.gameId === 'string' && req.query.gameId ? req.query.gameId : undefined;
    const result = await listGameHistory({
      gameId,
      page: Number(req.query.page ?? 1),
      limit: Number(req.query.limit ?? 20),
    });
    res.json(result);
  }),
);

gamesRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const game = await createGame(req.body ?? {}, getCtx(res));
    res.status(201).json(gameSnapshot(game));
  }),
);

gamesRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const game = await updateGame(req.params.id, req.body ?? {}, getCtx(res));
    res.json(gameSnapshot(game));
  }),
);

gamesRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    await deleteGame(req.params.id, getCtx(res));
    res.json({ ok: true });
  }),
);
