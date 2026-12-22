import { Schema, model, type Document, type Model } from 'mongoose';
import { COLLECTIONS } from '../config/constants';

export interface IChatRewardSettings extends Document {
  key: string;
  enabled: boolean;
  rewardAmount: number;
  cooldownSeconds: number;
  /** Bonus chance in percent (0-100). */
  bonusChance: number;
  bonusMin: number;
  bonusMax: number;
  minMessageLength: number;
  excludedChannelIds: string[];
  excludedRoleIds: string[];
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<IChatRewardSettings>(
  {
    key: { type: String, required: true, unique: true, default: 'default' },
    enabled: { type: Boolean, default: true },
    rewardAmount: { type: Number, default: 10, min: 0 },
    cooldownSeconds: { type: Number, default: 60, min: 0, max: 86400 },
    bonusChance: { type: Number, default: 10, min: 0, max: 100 },
    bonusMin: { type: Number, default: 10, min: 0 },
    bonusMax: { type: Number, default: 100, min: 0 },
    minMessageLength: { type: Number, default: 5, min: 0, max: 2000 },
    excludedChannelIds: { type: [String], default: [] },
    excludedRoleIds: { type: [String], default: [] },
  },
  { timestamps: true, collection: COLLECTIONS.chatRewardSettings },
);

export const ChatRewardSettingsModel: Model<IChatRewardSettings> = model<IChatRewardSettings>(
  'ChatRewardSettings',
  schema,
);
