import { Schema, model, type Document, type Model } from 'mongoose';
import { COLLECTIONS } from '../config/constants';

export interface IShopItem extends Document {
  name: string;
  description: string;
  price: number;
  imageUrl: string | null;
  /** Remaining stock. Ignored when unlimited is true. */
  stock: number;
  unlimited: boolean;
  enabled: boolean;
  soldCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const shopItemSchema = new Schema<IShopItem>(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    description: { type: String, default: '', maxlength: 1000 },
    price: { type: Number, required: true, min: 1 },
    imageUrl: { type: String, default: null, maxlength: 1000 },
    stock: { type: Number, default: 0, min: 0 },
    unlimited: { type: Boolean, default: false },
    enabled: { type: Boolean, default: true },
    soldCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true, collection: COLLECTIONS.shopItems },
);

shopItemSchema.index({ enabled: 1 });

export const ShopItem: Model<IShopItem> = model<IShopItem>('ShopItem', shopItemSchema);
