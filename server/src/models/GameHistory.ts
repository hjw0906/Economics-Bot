import { Schema, Types, model, type Document, type Model } from 'mongoose';
import { COLLECTIONS } from '../config/constants';

export interface IGameHistory extends Document {
  userId: string;
  gameId: Types.ObjectId;
  gameKey: string;
  gameName: string;
  input: Record<string, unknown>;
  outcome: Record<string, unknown>;
  won: boolean;
  reward: number;
  requestKey: string | null;
  createdAt: Date;
}

const schema = new Schema<IGameHistory>(
  {
    userId: { type: String, required: true, index: true },
    gameId: { type: Schema.Types.ObjectId, ref: 'Game', required: true, index: true },
    gameKey: { type: String, required: true },
    gameName: { type: String, required: true },
    input: { type: Schema.Types.Mixed, default: {} },
    outcome: { type: Schema.Types.Mixed, default: {} },
    won: { type: Boolean, default: false },
    reward: { type: Number, default: 0, min: 0 },
    requestKey: { type: String, default: null },
    createdAt: { type: Date, default: () => new Date() },
  },
  { timestamps: false, collection: COLLECTIONS.gameHistory },
);

schema.index({ userId: 1, createdAt: -1 });
schema.index({ gameId: 1, createdAt: -1 });
schema.index({ createdAt: -1 });
schema.index(
  { requestKey: 1 },
  { unique: true, partialFilterExpression: { requestKey: { $type: 'string' } } },
);

export const GameHistory: Model<IGameHistory> = model<IGameHistory>('GameHistory', schema);
