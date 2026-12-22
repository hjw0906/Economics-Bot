import { Schema, model, type Document, type Model } from 'mongoose';
import { COLLECTIONS } from '../config/constants';

export interface IAdminAccount extends Document {
  username: string;
  passwordHash: string;
  passwordChangedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<IAdminAccount>(
  {
    username: { type: String, required: true, unique: true, trim: true, maxlength: 64 },
    passwordHash: { type: String, required: true },
    passwordChangedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: COLLECTIONS.adminAccount },
);

export const AdminAccountModel: Model<IAdminAccount> = model<IAdminAccount>(
  'AdminAccount',
  schema,
);
