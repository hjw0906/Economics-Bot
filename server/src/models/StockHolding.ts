import { Schema, Types, model, type Document, type Model } from 'mongoose';
import { COLLECTIONS } from '../config/constants';

export interface IStockHolding extends Document {
  userId: string;
  stockId: Types.ObjectId;
  symbol: string;
  quantity: number;
  averagePrice: number;
  totalCost: number;
  createdAt: Date;
  updatedAt: Date;
}

const stockHoldingSchema = new Schema<IStockHolding>(
  {
    userId: { type: String, required: true, index: true },
    stockId: { type: Schema.Types.ObjectId, ref: 'Stock', required: true, index: true },
    symbol: { type: String, required: true, uppercase: true },
    quantity: { type: Number, required: true, min: 0 },
    averagePrice: { type: Number, required: true, min: 0 },
    totalCost: { type: Number, required: true, min: 0 },
  },
  { timestamps: true, collection: COLLECTIONS.stockHoldings },
);

stockHoldingSchema.index({ userId: 1, stockId: 1 }, { unique: true });
stockHoldingSchema.index({ stockId: 1, quantity: 1 });

export const StockHolding: Model<IStockHolding> = model<IStockHolding>('StockHolding', stockHoldingSchema);
