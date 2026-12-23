import { Schema, model, type Document, type Model } from 'mongoose';
import { COLLECTIONS, type TransactionType } from '../config/constants';

export interface ITransaction extends Document {
  userId: string;
  type: TransactionType;
  /** Signed change of the user's balance (positive = credit, negative = debit). */
  amount: number;
  balanceAfter: number;
  reason: string | null;
  metadata: Record<string, unknown>;
  requestKey: string | null;
  createdAt: Date;
}

const transactionSchema = new Schema<ITransaction>(
  {
    userId: { type: String, required: true, index: true },
    type: {
      type: String,
      required: true,
      enum: [
        'chat_reward',
        'chat_bonus',
        'admin_grant',
        'admin_deduct',
        'stock_buy',
        'stock_sell',
        'shop_purchase',
        'game_reward',
        'gamble',
        'transfer_out',
        'transfer_in',
      ],
    },
    amount: { type: Number, required: true },
    balanceAfter: { type: Number, required: true, min: 0 },
    reason: { type: String, default: null, maxlength: 500 },
    metadata: { type: Schema.Types.Mixed, default: {} },
    requestKey: { type: String, default: null },
    createdAt: { type: Date, default: () => new Date() },
  },
  { timestamps: false, collection: COLLECTIONS.transactions },
);

transactionSchema.index({ userId: 1, createdAt: -1 });
transactionSchema.index({ type: 1, createdAt: -1 });
transactionSchema.index({ createdAt: -1 });
transactionSchema.index(
  { requestKey: 1 },
  { unique: true, partialFilterExpression: { requestKey: { $type: 'string' } } },
);

export const TransactionModel: Model<ITransaction> = model<ITransaction>('Transaction', transactionSchema);
