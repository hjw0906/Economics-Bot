import type { ClientSession } from 'mongoose';
import { withTransaction } from '../database/transaction';
import { User, type IUser } from '../models/User';
import { TransactionModel, type ITransaction } from '../models/Transaction';
import { AppError, insufficientBalance } from '../utils/errors';
import type { TransactionType } from '../config/constants';

export interface DiscordProfile {
  discordId: string;
  username: string;
  displayName?: string | null;
  avatar?: string | null;
}

export const MAX_POKE_AMOUNT = 1_000_000_000_000; // 1 trillion safety cap

/** Creates the user document if it does not exist, and refreshes the Discord profile. */
export async function ensureUser(profile: DiscordProfile, session?: ClientSession): Promise<IUser> {
  const now = new Date();
  const update: Record<string, unknown> = {
    $set: {
      username: profile.username || '알 수 없음',
      displayName: profile.displayName ?? null,
      avatar: profile.avatar ?? null,
    },
    $setOnInsert: {
      discordId: profile.discordId,
      balance: 0,
      totalEarned: 0,
      totalSpent: 0,
      lastChatRewardAt: null,
      lastActivityAt: now,
    },
  };
  try {
    const doc = await User.findOneAndUpdate({ discordId: profile.discordId }, update, {
      new: true,
      upsert: true,
      setDefaultsOnInsert: true,
      session,
    });
    if (doc) return doc;
  } catch (err: any) {
    if (err?.code !== 11000) throw err;
  }
  const existing = await User.findOne({ discordId: profile.discordId }).session(session ?? null);
  if (!existing) throw new AppError(500, 'USER_UPSERT_FAILED', '이용자 정보를 생성하지 못했습니다.');
  return existing;
}

export async function findUser(discordId: string, session?: ClientSession): Promise<IUser | null> {
  return User.findOne({ discordId }).session(session ?? null);
}

export async function transactionExists(requestKey: string, session?: ClientSession): Promise<boolean> {
  const found = await TransactionModel.exists({ requestKey }).session(session ?? null);
  return Boolean(found);
}

export async function assertNotDuplicate(requestKey: string | null | undefined, session?: ClientSession): Promise<void> {
  if (!requestKey) return;
  if (await transactionExists(requestKey, session)) {
    throw new AppError(409, 'DUPLICATE_REQUEST', '이미 처리된 요청입니다.');
  }
}

interface LedgerEntry {
  discordId: string;
  amount: number;
  type: TransactionType;
  reason?: string | null;
  metadata?: Record<string, unknown>;
  requestKey?: string | null;
  session: ClientSession;
  updateProfile?: Partial<Pick<DiscordProfile, 'username' | 'displayName' | 'avatar'>>;
}

/**
 * Adds Poke to a user and writes a transaction row.
 * Must be called inside withTransaction().
 */
export async function creditUser(entry: LedgerEntry): Promise<{ user: IUser; transaction: ITransaction }> {
  const { discordId, amount, type, session } = entry;
  if (!Number.isInteger(amount) || amount < 0 || amount > MAX_POKE_AMOUNT) {
    throw new AppError(400, 'INVALID_AMOUNT', '금액이 올바르지 않습니다.');
  }
  await assertNotDuplicate(entry.requestKey, session);
  const now = new Date();
  const set: Record<string, unknown> = { lastActivityAt: now };
  if (entry.updateProfile?.username) set.username = entry.updateProfile.username;
  if (entry.updateProfile?.displayName !== undefined) set.displayName = entry.updateProfile.displayName;
  if (entry.updateProfile?.avatar !== undefined) set.avatar = entry.updateProfile.avatar;

  const user = await User.findOneAndUpdate(
    { discordId },
    { $inc: { balance: amount, totalEarned: amount }, $set: set },
    { new: true, session },
  );
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', '이용자를 찾을 수 없습니다.');

  const [transaction] = await TransactionModel.create(
    [
      {
        userId: discordId,
        type,
        amount,
        balanceAfter: user.balance,
        reason: entry.reason ?? null,
        metadata: entry.metadata ?? {},
        requestKey: entry.requestKey ?? null,
        createdAt: now,
      },
    ],
    { session },
  );
  return { user, transaction };
}

/**
 * Removes Poke from a user if the balance is sufficient, and writes a transaction row.
 * Must be called inside withTransaction(). The conditional update prevents double spending.
 */
export async function debitUser(entry: LedgerEntry): Promise<{ user: IUser; transaction: ITransaction }> {
  const { discordId, amount, type, session } = entry;
  if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_POKE_AMOUNT) {
    throw new AppError(400, 'INVALID_AMOUNT', '금액이 올바르지 않습니다.');
  }
  await assertNotDuplicate(entry.requestKey, session);
  const now = new Date();
  const set: Record<string, unknown> = { lastActivityAt: now };
  if (entry.updateProfile?.username) set.username = entry.updateProfile.username;
  if (entry.updateProfile?.displayName !== undefined) set.displayName = entry.updateProfile.displayName;
  if (entry.updateProfile?.avatar !== undefined) set.avatar = entry.updateProfile.avatar;

  const user = await User.findOneAndUpdate(
    { discordId, balance: { $gte: amount } },
    { $inc: { balance: -amount, totalSpent: amount }, $set: set },
    { new: true, session },
  );
  if (!user) {
    const existing = await User.findOne({ discordId }).session(session);
    if (!existing) throw new AppError(404, 'USER_NOT_FOUND', '이용자를 찾을 수 없습니다.');
    throw insufficientBalance(amount, existing.balance);
  }

  const [transaction] = await TransactionModel.create(
    [
      {
        userId: discordId,
        type,
        amount: -amount,
        balanceAfter: user.balance,
        reason: entry.reason ?? null,
        metadata: entry.metadata ?? {},
        requestKey: entry.requestKey ?? null,
        createdAt: now,
      },
    ],
    { session },
  );
  return { user, transaction };
}

/**
 * Transfers Poke between two Discord users in one transaction.
 * Uses separate request keys for the sender and recipient rows so both stay idempotent.
 */
export async function transferPoke(params: {
  from: DiscordProfile;
  to: DiscordProfile;
  amount: unknown;
  requestKey?: string | null;
}) {
  if (params.from.discordId === params.to.discordId) {
    throw new AppError(400, 'BAD_REQUEST', '자신에게는 송금할 수 없습니다.');
  }
  const amount = Number(params.amount);
  if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_POKE_AMOUNT) {
    throw new AppError(400, 'INVALID_AMOUNT', '송금 금액은 1 이상의 정수여야 합니다.');
  }

  await ensureUser(params.from);
  const outKey = params.requestKey ? `${params.requestKey}:out` : null;
  const inKey = params.requestKey ? `${params.requestKey}:in` : null;

  return withTransaction(async (session) => {
    if (outKey && inKey) {
      const duplicate = await TransactionModel.exists({ requestKey: { $in: [outKey, inKey] } }).session(session);
      if (duplicate) throw new AppError(409, 'DUPLICATE_REQUEST', '이미 처리된 요청입니다.');
    }
    // Create the recipient inside the transaction so a failed transfer leaves no partial user.
    await ensureUser(params.to, session);

    const debit = await debitUser({
      discordId: params.from.discordId,
      amount,
      type: 'transfer_out',
      reason: `${params.to.username}님에게 송금`,
      metadata: { direction: 'out', counterpartId: params.to.discordId, counterpartUsername: params.to.username },
      requestKey: outKey,
      session,
      updateProfile: params.from,
    });
    const credit = await creditUser({
      discordId: params.to.discordId,
      amount,
      type: 'transfer_in',
      reason: `${params.from.username}님에게서 송금`,
      metadata: { direction: 'in', counterpartId: params.from.discordId, counterpartUsername: params.from.username },
      requestKey: inKey,
      session,
      updateProfile: params.to,
    });

    return {
      amount,
      from: { discordId: params.from.discordId, username: debit.user.username },
      to: { discordId: params.to.discordId, username: credit.user.username },
      balance: debit.user.balance,
      recipientBalance: credit.user.balance,
    };
  });
}
