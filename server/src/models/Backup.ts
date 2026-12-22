import { Schema, model, type Document, type Model } from 'mongoose';
import { COLLECTIONS } from '../config/constants';

export interface IBackup extends Document {
  label: string;
  collections: Array<{ name: string; count: number }>;
  sizeBytes: number;
  payload: Buffer;
  createdBy: string | null;
  createdAt: Date;
}

const schema = new Schema<IBackup>(
  {
    label: { type: String, default: 'auto' },
    collections: { type: [{ name: String, count: Number, _id: false }], default: [] },
    sizeBytes: { type: Number, default: 0 },
    payload: { type: Buffer, required: true },
    createdBy: { type: String, default: null },
    createdAt: { type: Date, default: () => new Date() },
  },
  { timestamps: false, collection: COLLECTIONS.backups },
);

schema.index({ createdAt: -1 });

export const BackupModel: Model<IBackup> = model<IBackup>('Backup', schema);
