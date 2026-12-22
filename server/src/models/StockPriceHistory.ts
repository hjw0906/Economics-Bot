import { Schema, Types, model, type Document, type Model } from 'mongoose';
import { COLLECTIONS } from '../config/constants';

export interface IStockPriceHistory extends Document {
  stockId: Types.ObjectId;
  symbol: string;
  previousPrice: number;
  newPrice: number;
  changeRate: number;
  changedAt: Date;
}

const schema = new Schema<IStockPriceHistory>(
  {
    stockId: { type: Schema.Types.ObjectId, ref: 'Stock', required: true, index: true },
    symbol: { type: String, required: true, uppercase: true },
    previousPrice: { type: Number, required: true },
    newPrice: { type: Number, required: true },
    changeRate: { type: Number, required: true },
    changedAt: { type: Date, default: () => new Date() },
  },
  { timestamps: false, collection: COLLECTIONS.stockPriceHistory },
);

schema.index({ stockId: 1, changedAt: -1 });

export const StockPriceHistory: Model<IStockPriceHistory> = model<IStockPriceHistory>(
  'StockPriceHistory',
  schema,
);
