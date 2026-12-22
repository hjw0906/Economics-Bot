import { ChatRewardSettingsModel, type IChatRewardSettings } from '../models/ChatRewardSettings';
import { GamblingSettingsModel, type IGamblingSettings } from '../models/GamblingSettings';
import { SystemSettingsModel, type ISystemSettings } from '../models/SystemSettings';
import { env } from '../config/env';
import { DEFAULT_GAMBLING_MODES } from '../config/constants';

async function getOrCreate<T>(model: { findOneAndUpdate: Function; findOne: Function }, key: string, defaults: Record<string, unknown>): Promise<T> {
  try {
    const doc = await model.findOneAndUpdate(
      { key },
      { $setOnInsert: { key, ...defaults } },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    );
    if (doc) return doc as T;
  } catch (err: any) {
    // Duplicate key can happen when two upserts race on first boot.
    if (err?.code !== 11000) throw err;
  }
  const existing = await model.findOne({ key });
  if (!existing) throw new Error(`Settings document not found for key ${key}`);
  return existing as T;
}

export async function getChatRewardSettings(): Promise<IChatRewardSettings> {
  return getOrCreate<IChatRewardSettings>(ChatRewardSettingsModel, 'default', {
    enabled: true,
    rewardAmount: 10,
    cooldownSeconds: 60,
    bonusChance: 10,
    bonusMin: 10,
    bonusMax: 100,
    minMessageLength: 5,
    excludedChannelIds: [],
    excludedRoleIds: [],
  });
}

export async function getGamblingSettings(): Promise<IGamblingSettings> {
  return getOrCreate<IGamblingSettings>(GamblingSettingsModel, 'default', {
    enabled: true,
    winProbability: 45,
    minBet: 100,
    maxBet: 100000,
    winMultiplier: 2,
    lossRatio: 100,
    modes: DEFAULT_GAMBLING_MODES.map((m) => ({ ...m })),
    boost: {
      enabled: true,
      probabilityBonus: 10,
      maxWinProbability: 80,
      pricingType: 'fixed',
      fixedPrice: 1000,
      feePercent: 10,
      allowedModes: DEFAULT_GAMBLING_MODES.map((m) => m.key),
    },
  });
}

export async function getSystemSettings(): Promise<ISystemSettings> {
  return getOrCreate<ISystemSettings>(SystemSettingsModel, 'global', {
    stockPriceChangeEnabled: true,
    stockUpdateIntervalMinutes: 60,
    backupEnabled: true,
    backupIntervalHours: env.backupIntervalHours,
  });
}
