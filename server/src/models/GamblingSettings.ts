import { Schema, model, type Document, type Model } from 'mongoose';
import { COLLECTIONS, DEFAULT_GAMBLING_MODES } from '../config/constants';

export interface IGamblingMode {
  key: string;
  name: string;
  enabled: boolean;
  winProbability: number | null;
  winMultiplier: number | null;
  lossRatio: number | null;
}

export interface IGamblingBoost {
  enabled: boolean;
  probabilityBonus: number;
  maxWinProbability: number;
  pricingType: 'fixed' | 'percentage';
  fixedPrice: number;
  feePercent: number;
  allowedModes: string[];
}

export interface IGamblingSettings extends Document {
  key: string;
  enabled: boolean;
  /** Base win probability in percent (0-100). */
  winProbability: number;
  minBet: number;
  maxBet: number;
  /** Payout multiplier applied to the stake on a win (e.g. 2 = stake * 2). */
  winMultiplier: number;
  /** Percent of the stake lost on a loss (0-100). */
  lossRatio: number;
  modes: IGamblingMode[];
  boost: IGamblingBoost;
  updatedAt: Date;
  createdAt: Date;
}

const modeSchema = new Schema<IGamblingMode>(
  {
    key: { type: String, required: true },
    name: { type: String, required: true },
    enabled: { type: Boolean, default: true },
    winProbability: { type: Number, default: null, min: 0, max: 100 },
    winMultiplier: { type: Number, default: null, min: 0.01 },
    lossRatio: { type: Number, default: null, min: 0, max: 100 },
  },
  { _id: false },
);

const boostSchema = new Schema<IGamblingBoost>(
  {
    enabled: { type: Boolean, default: true },
    probabilityBonus: { type: Number, default: 10, min: 0, max: 100 },
    maxWinProbability: { type: Number, default: 80, min: 1, max: 100 },
    pricingType: { type: String, enum: ['fixed', 'percentage'], default: 'fixed' },
    fixedPrice: { type: Number, default: 1000, min: 0 },
    feePercent: { type: Number, default: 10, min: 0, max: 100 },
    allowedModes: { type: [String], default: ['coin', 'dice', 'roulette'] },
  },
  { _id: false },
);

const gamblingSchema = new Schema<IGamblingSettings>(
  {
    key: { type: String, required: true, unique: true, default: 'default' },
    enabled: { type: Boolean, default: true },
    winProbability: { type: Number, default: 45, min: 0, max: 100 },
    minBet: { type: Number, default: 100, min: 1 },
    maxBet: { type: Number, default: 100000, min: 1 },
    winMultiplier: { type: Number, default: 2, min: 0.01, max: 100 },
    lossRatio: { type: Number, default: 100, min: 0, max: 100 },
    modes: { type: [modeSchema], default: () => DEFAULT_GAMBLING_MODES.map((m) => ({ ...m })) },
    boost: { type: boostSchema, default: () => ({}) },
  },
  { timestamps: true, collection: COLLECTIONS.gamblingSettings },
);

export const GamblingSettingsModel: Model<IGamblingSettings> = model<IGamblingSettings>(
  'GamblingSettings',
  gamblingSchema,
);
