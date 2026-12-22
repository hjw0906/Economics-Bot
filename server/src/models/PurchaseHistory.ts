import { Schema, Types, model, type Document, type Model } from 'mongoose';
import { COLLECTIONS } from '../config/constants';

export interface IPurchaseHistory extends Document {
  userId: string;
  itemId: Types.ObjectId;
  itemName: string;
  imageUrl: string | null;
  unitPrice: number;
  quantity: number;
  totalPrice: number;
  createdAt: Date;
}

const schema = new Schema<IPurchaseHistory>(
  {
    userId: { type: String, required: true, index: true },
    itemId: { type: Schema.Types.ObjectId, ref: 'ShopItem', required: true, index: true },
    itemName: { type: String, required: true },
    imageUrl: { type: String, default: null },
    unitPrice: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
    totalPrice: { type: Number, required: true, min: 0 },
    createdAt: { type: Date, default: () => new Date() },
  },
  { timestamps: false, collection: COLLECTIONS.purchaseHistory },
);

schema.index({ userId: 1, createdAt: -1 });
schema.index({ createdAt: -1 });

export const PurchaseHistory: Model<IPurchaseHistory> = model<IPurchaseHistory>('PurchaseHistory', schema);
