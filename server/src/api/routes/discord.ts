import { Router } from 'express';
import { asyncHandler } from '../http';
import { getDiscordGuildInfo } from '../../bot/client';

export const discordRouter = Router();

discordRouter.get(
  '/guild',
  asyncHandler(async (_req, res) => {
    res.json(getDiscordGuildInfo());
  }),
);
