import { Router } from 'express';
import { asyncHandler, getCtx } from '../http';
import { getChatRewardSettings } from '../../services/settings';
import { updateChatRewardSettings, chatRewardSnapshot } from '../../services/chatReward';

export const chatRewardRouter = Router();

chatRewardRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const settings = await getChatRewardSettings();
    res.json(chatRewardSnapshot(settings));
  }),
);

chatRewardRouter.put(
  '/',
  asyncHandler(async (req, res) => {
    const updated = await updateChatRewardSettings(req.body ?? {}, getCtx(res));
    res.json(chatRewardSnapshot(updated));
  }),
);
