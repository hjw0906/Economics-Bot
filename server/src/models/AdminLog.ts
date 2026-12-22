import { Schema, model, type Document, type Model } from 'mongoose';
import { COLLECTIONS } from '../config/constants';

export interface IAdminLog extends Document {
  action: string;
  category: 'admin' | 'economy' | 'system' | 'auth';
  actor: 'admin' | 'system' | 'discord_user';
  actorId: string | null;
  targetType: string;
  targetId: string;
  targetLabel: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
  sessionId: string | null;
  ip: string | null;
  createdAt: Date;
}

const schema = new Schema<IAdminLog>(
  {
    action: { type: String, required: true },
    category: { type: String, enum: ['admin', 'economy', 'system', 'auth'], required: true },
    actor: { type: String, enum: ['admin', 'system', 'discord_user'], default: 'admin' },
    actorId: { type: String, default: null },
    targetType: { type: String, default: 'system' },
    targetId: { type: String, default: '' },
    targetLabel: { type: String, default: '' },
    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: null },
    reason: { type: String, default: null, maxlength: 500 },
    sessionId: { type: String, default: null },
    ip: { type: String, default: null },
    createdAt: { type: Date, default: () => new Date() },
  },
  { timestamps: false, collection: COLLECTIONS.adminLogs },
);

schema.index({ createdAt: -1 });
schema.index({ action: 1, createdAt: -1 });
schema.index({ targetId: 1, createdAt: -1 });
schema.index({ sessionId: 1, createdAt: -1 });

export const AdminLog: Model<IAdminLog> = model<IAdminLog>('AdminLog', schema);
