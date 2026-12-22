import { Schema, model, type Document, type Model } from 'mongoose';
import { COLLECTIONS, GAME_TYPES, type GameType } from '../config/constants';

export interface IGameConfig {
  numberMin?: number;
  numberMax?: number;
  boxCount?: number;
  winChance?: number;
  minReward?: number;
  maxReward?: number;
}

export interface IGame extends Document {
  key: string;
  name: string;
  description: string;
  type: GameType;
  enabled: boolean;
  /** Base reward in Poke. */
  rewardAmount: number;
  /** Reward condition label: exact_match | chance | always. */
  rewardCondition: 'exact_match' | 'chance' | 'always';
  config: IGameConfig;
  /** Max participations per user per day. 0 = unlimited. */
  dailyLimit: number;
  /** Max total reward per user per day. 0 = unlimited. */
  dailyRewardLimit: number;
  createdAt: Date;
  updatedAt: Date;
}

const gameSchema = new Schema<IGame>(
  {
    key: { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: 40 },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, default: '', maxlength: 500 },
    type: { type: String, enum: GAME_TYPES, required: true },
    enabled: { type: Boolean, default: true },
    rewardAmount: { type: Number, required: true, min: 0 },
    rewardCondition: { type: String, enum: ['exact_match', 'chance', 'always'], default: 'chance' },
    config: { type: Schema.Types.Mixed, default: {} },
    dailyLimit: { type: Number, default: 5, min: 0, max: 1000 },
    dailyRewardLimit: { type: Number, default: 5000, min: 0 },
  },
  { timestamps: true, collection: COLLECTIONS.games },
);

gameSchema.index({ enabled: 1 });

export const GameModel: Model<IGame> = model<IGame>('Game', gameSchema);
