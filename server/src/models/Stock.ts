import { Schema, model, type Document, type Model } from 'mongoose';
import { COLLECTIONS, STOCK_PRICE_TYPES, type StockPriceType } from '../config/constants';

export interface IStock extends Document {
  name: string;
  symbol: string;
  description: string;
  currentPrice: number;
  previousPrice: number;
  changeRate: number;
  priceType: StockPriceType;
  /** Maximum percent move per tick (positive number, e.g. 5 means ±5%). */
  volatility: number;
  minPrice: number;
  maxPrice: number;
  enabled: boolean;
  priceEnabled: boolean;
  lastPriceUpdatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const stockSchema = new Schema<IStock>(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    symbol: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 12 },
    description: { type: String, default: '', maxlength: 500 },
    currentPrice: { type: Number, required: true, min: 1 },
    previousPrice: { type: Number, required: true, min: 1 },
    changeRate: { type: Number, default: 0 },
    priceType: { type: String, enum: STOCK_PRICE_TYPES, default: 'normal' },
    volatility: { type: Number, default: 5, min: 0, max: 100 },
    minPrice: { type: Number, default: 100, min: 1 },
    maxPrice: { type: Number, default: 100000, min: 1 },
    enabled: { type: Boolean, default: true },
    priceEnabled: { type: Boolean, default: true },
    lastPriceUpdatedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: COLLECTIONS.stocks },
);

stockSchema.index({ enabled: 1 });

export const Stock: Model<IStock> = model<IStock>('Stock', stockSchema);
