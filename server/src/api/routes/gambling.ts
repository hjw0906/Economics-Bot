import { Router } from 'express';
import { asyncHandler, getCtx } from '../http';
import { getGamblingSettings } from '../../services/settings';
import { updateGamblingSettings, gamblingSnapshot } from '../../services/gambling';

export const gamblingRouter = Router();

// Note: gambling history/statistics endpoints are intentionally not provided.
gamblingRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const settings = await getGamblingSettings();
    res.json(gamblingSnapshot(settings));
  }),
);

gamblingRouter.put(
  '/',
  asyncHandler(async (req, res) => {
    const updated = await updateGamblingSettings(req.body ?? {}, getCtx(res));
    res.json(gamblingSnapshot(updated));
  }),
);
