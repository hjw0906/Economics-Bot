import { Schema, model, type Document, type Model } from 'mongoose';
import { COLLECTIONS } from '../config/constants';

export interface ISystemSettings extends Document {
  key: string;
  stockPriceChangeEnabled: boolean;
  /** Interval in minutes between automatic stock price ticks. */
  stockUpdateIntervalMinutes: number;
  backupEnabled: boolean;
  backupIntervalHours: number;
  lastStockUpdateAt: Date | null;
  lastBackupAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<ISystemSettings>(
  {
    key: { type: String, required: true, unique: true, default: 'global' },
    stockPriceChangeEnabled: { type: Boolean, default: true },
    stockUpdateIntervalMinutes: { type: Number, default: 60, min: 1, max: 1440 },
    backupEnabled: { type: Boolean, default: true },
    backupIntervalHours: { type: Number, default: 24, min: 1, max: 168 },
    lastStockUpdateAt: { type: Date, default: null },
    lastBackupAt: { type: Date, default: null },
  },
  { timestamps: true, collection: COLLECTIONS.systemSettings },
);

export const SystemSettingsModel: Model<ISystemSettings> = model<ISystemSettings>(
  'SystemSettings',
  schema,
);
