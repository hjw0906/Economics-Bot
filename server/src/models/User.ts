import { Schema, model, type Document, type Model } from 'mongoose';
import { COLLECTIONS } from '../config/constants';

export interface IUser extends Document {
  discordId: string;
  username: string;
  displayName: string | null;
  avatar: string | null;
  balance: number;
  totalEarned: number;
  totalSpent: number;
  lastChatRewardAt: Date | null;
  lastActivityAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    discordId: { type: String, required: true, unique: true, index: true },
    username: { type: String, required: true, default: '알 수 없음', trim: true, maxlength: 100 },
    displayName: { type: String, default: null, maxlength: 100 },
    avatar: { type: String, default: null },
    balance: { type: Number, required: true, default: 0, min: 0 },
    totalEarned: { type: Number, required: true, default: 0, min: 0 },
    totalSpent: { type: Number, required: true, default: 0, min: 0 },
    lastChatRewardAt: { type: Date, default: null },
    lastActivityAt: { type: Date, default: () => new Date() },
  },
  { timestamps: true, collection: COLLECTIONS.users },
);

userSchema.index({ balance: -1 });
userSchema.index({ lastActivityAt: -1 });
userSchema.index({ username: 'text' });

export const User: Model<IUser> = model<IUser>('User', userSchema);

export function avatarUrl(discordId: string, avatar: string | null | undefined): string {
  if (!avatar) {
    const idx = Number(BigInt(discordId || '0') % BigInt(5));
    return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
  }
  if (avatar.startsWith('http')) return avatar;
  return `https://cdn.discordapp.com/avatars/${discordId}/${avatar}.png?size=128`;
}

export function publicUserProfile(user: IUser) {
  return {
    discordId: user.discordId,
    username: user.username,
    displayName: user.displayName,
    avatarUrl: avatarUrl(user.discordId, user.avatar),
    balance: user.balance,
    totalEarned: user.totalEarned,
    totalSpent: user.totalSpent,
    lastActivityAt: user.lastActivityAt,
    createdAt: user.createdAt,
  };
}
