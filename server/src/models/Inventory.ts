import { Schema, Types, model, type Document, type Model } from 'mongoose';
import { COLLECTIONS } from '../config/constants';

export interface IInventory extends Document {
  userId: string;
  itemId: Types.ObjectId;
  itemName: string;
  quantity: number;
  createdAt: Date;
  updatedAt: Date;
}

const inventorySchema = new Schema<IInventory>(
  {
    userId: { type: String, required: true, index: true },
    itemId: { type: Schema.Types.ObjectId, ref: 'ShopItem', required: true, index: true },
    itemName: { type: String, required: true },
    quantity: { type: Number, required: true, min: 0 },
  },
  { timestamps: true, collection: COLLECTIONS.inventories },
);

inventorySchema.index({ userId: 1, itemId: 1 }, { unique: true });

export const Inventory: Model<IInventory> = model<IInventory>('Inventory', inventorySchema);
