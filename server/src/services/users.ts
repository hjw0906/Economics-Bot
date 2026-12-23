import { Types } from 'mongoose';
import { withTransaction } from '../database/transaction';
import { User, avatarUrl, type IUser } from '../models/User';
import { TransactionModel } from '../models/Transaction';
import { Inventory } from '../models/Inventory';
import { ShopItem } from '../models/ShopItem';
import { COLLECTIONS } from '../config/constants';
import { creditUser, debitUser, findUser, MAX_POKE_AMOUNT } from './ledger';
import { writeAdminLog, type RequestContext } from './logs';
import { getUserHoldings } from './stocks';
import { getUserInventory, getUserPurchases } from './shop';
import { getGameStats, getUserGameHistory } from './games';
import { badRequest, insufficientBalance, notFound, validationError } from '../utils/errors';
import { requireString } from '../utils/number';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface UserListQuery {
  search?: string;
  sort?: 'assets' | 'balance' | 'recent' | 'created' | 'username';
  order?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}

function userLookupStages() {
  return [
    {
      $lookup: {
        from: COLLECTIONS.stockHoldings,
        let: { uid: '$discordId' },
        pipeline: [
          { $match: { $expr: { $eq: ['$userId', '$$uid'] } } },
          { $lookup: { from: COLLECTIONS.stocks, localField: 'stockId', foreignField: '_id', as: 'stock' } },
          { $unwind: { path: '$stock', preserveNullAndEmptyArrays: true } },
          {
            $group: {
              _id: null,
              stockValue: { $sum: { $multiply: ['$quantity', { $ifNull: ['$stock.currentPrice', 0] }] } },
              stockCost: { $sum: '$totalCost' },
              holdingCount: { $sum: { $cond: [{ $gt: ['$quantity', 0] }, 1, 0] } },
            },
          },
        ],
        as: 'stockAgg',
      },
    },
    {
      $addFields: {
        stockValue: { $ifNull: [{ $arrayElemAt: ['$stockAgg.stockValue', 0] }, 0] },
        stockCost: { $ifNull: [{ $arrayElemAt: ['$stockAgg.stockCost', 0] }, 0] },
        holdingCount: { $ifNull: [{ $arrayElemAt: ['$stockAgg.holdingCount', 0] }, 0] },
      },
    },
    { $addFields: { totalAssets: { $add: ['$balance', '$stockValue'] } } },
  ];
}

function mapAdminUser(u: Record<string, any>) {
  return {
    discordId: u.discordId as string,
    username: u.username as string,
    displayName: (u.displayName ?? null) as string | null,
    avatarUrl: avatarUrl(u.discordId, u.avatar),
    balance: Math.round(u.balance),
    stockValue: Math.round(u.stockValue),
    stockCost: Math.round(u.stockCost),
    totalAssets: Math.round(u.totalAssets),
    holdingCount: u.holdingCount as number,
    totalEarned: Math.round(u.totalEarned),
    totalSpent: Math.round(u.totalSpent),
    lastActivityAt: u.lastActivityAt as Date,
    createdAt: u.createdAt as Date,
  };
}

export async function listUsers(query: UserListQuery) {
  const page = Math.max(1, Math.trunc(query.page ?? 1));
  const limit = Math.min(Math.max(1, Math.trunc(query.limit ?? 20)), 100);
  const sortKeyMap: Record<string, Record<string, 1 | -1>> = {
    assets: { totalAssets: -1, balance: -1 },
    balance: { balance: -1 },
    recent: { lastActivityAt: -1 },
    created: { createdAt: -1 },
    username: { username: 1 },
  };
  const sortKey = query.sort && sortKeyMap[query.sort] ? query.sort : 'assets';
  const sortStage: Record<string, 1 | -1> = { ...sortKeyMap[sortKey] };
  if (query.order === 'asc') {
    for (const k of Object.keys(sortStage)) sortStage[k] = sortStage[k] === 1 ? -1 : 1;
  }

  const match: Record<string, unknown> = {};
  if (query.search && query.search.trim()) {
    const rx = new RegExp(escapeRegex(query.search.trim()), 'i');
    match.$or = [{ username: rx }, { displayName: rx }, { discordId: rx }];
  }

  const pipeline: any[] = [];
  if (Object.keys(match).length > 0) pipeline.push({ $match: match });
  pipeline.push(...userLookupStages());
  pipeline.push({ $sort: sortStage });
  pipeline.push({
    $facet: {
      items: [{ $skip: (page - 1) * limit }, { $limit: limit }],
      total: [{ $count: 'count' }],
    },
  });

  const [result] = await User.aggregate(pipeline);
  const items = (result?.items ?? []).map(mapAdminUser);
  const total = (result?.total?.[0]?.count as number) ?? 0;
  return { items, total, page, totalPages: Math.max(1, Math.ceil(total / limit)), limit };
}

export async function getUserDetail(discordId: string) {
  const user = await findUser(discordId);
  if (!user) throw notFound('이용자를 찾을 수 없습니다.');
  const [holdings, inventory, purchases, txPage, gameHistory, recentTx] = await Promise.all([
    getUserHoldings(discordId),
    getUserInventory(discordId),
    getUserPurchases(discordId, 1, 20),
    TransactionModel.find({ userId: discordId }).sort({ createdAt: -1 }).limit(30).lean(),
    getUserGameHistory(discordId, 1, 10),
    TransactionModel.find({ userId: discordId }).sort({ createdAt: -1 }).limit(1).lean(),
  ]);
  const stockValue = holdings.reduce((sum, h) => sum + h.marketValue, 0);
  return {
    user: {
      discordId: user.discordId,
      username: user.username,
      displayName: user.displayName,
      avatarUrl: avatarUrl(user.discordId, user.avatar),
      balance: user.balance,
      totalEarned: user.totalEarned,
      totalSpent: user.totalSpent,
      stockValue,
      totalAssets: user.balance + stockValue,
      lastChatRewardAt: user.lastChatRewardAt,
      lastActivityAt: user.lastActivityAt,
      createdAt: user.createdAt,
    },
    holdings,
    inventory,
    purchases: purchases.items,
    gameHistory: gameHistory.items,
    transactions: txPage.map((t) => ({
      id: String(t._id),
      type: t.type,
      amount: t.amount,
      balanceAfter: t.balanceAfter,
      reason: t.reason,
      metadata: t.metadata,
      createdAt: t.createdAt,
    })),
    lastTransactionAt: recentTx[0]?.createdAt ?? null,
  };
}

export async function getRanking(limit = 10) {
  const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 50);
  const rows = await User.aggregate([
    ...userLookupStages(),
    { $sort: { totalAssets: -1, balance: -1, createdAt: 1 } },
    { $limit: safeLimit },
  ]);
  return rows.map((r, index) => ({ rank: index + 1, ...mapAdminUser(r) }));
}

export async function adminAdjustBalance(params: {
  discordId: string;
  type: 'grant' | 'deduct';
  amount: unknown;
  reason: unknown;
  ctx: RequestContext;
}) {
  const amount = Number(params.amount);
  if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_POKE_AMOUNT) {
    throw validationError('금액은 1 이상의 정수여야 합니다.');
  }
  const reason = requireString(params.reason, '사유', { min: 1, max: 300 });

  return withTransaction(async (session) => {
    const user = await User.findOne({ discordId: params.discordId }).session(session);
    if (!user) throw notFound('이용자를 찾을 수 없습니다.');
    const before = { balance: user.balance, totalEarned: user.totalEarned, totalSpent: user.totalSpent };

    let after;
    if (params.type === 'grant') {
      const res = await creditUser({
        discordId: params.discordId,
        amount,
        type: 'admin_grant',
        reason,
        metadata: { adminSessionId: params.ctx.sessionId },
        session,
      });
      after = res.user;
    } else {
      if (user.balance < amount) throw insufficientBalance(amount, user.balance);
      const res = await debitUser({
        discordId: params.discordId,
        amount,
        type: 'admin_deduct',
        reason,
        metadata: { adminSessionId: params.ctx.sessionId },
        session,
      });
      after = res.user;
    }

    await writeAdminLog(
      {
        action: params.type === 'grant' ? 'admin_grant' : 'admin_deduct',
        category: 'admin',
        actor: 'admin',
        targetType: 'user',
        targetId: params.discordId,
        targetLabel: after.username,
        before,
        after: { balance: after.balance, totalEarned: after.totalEarned, totalSpent: after.totalSpent, amount, type: params.type },
        reason,
        sessionId: params.ctx.sessionId,
        ip: params.ctx.ip,
      },
      session,
    );

    return {
      discordId: after.discordId,
      username: after.username,
      balance: after.balance,
      amount,
      type: params.type,
      reason,
    };
  });
}

const MAX_INVENTORY_QUANTITY = 1_000_000_000;

export async function adminAdjustInventory(params: {
  discordId: string;
  itemId: string;
  mode: 'add' | 'remove';
  quantity: unknown;
  ctx: RequestContext;
}) {
  if (!Types.ObjectId.isValid(params.itemId)) throw validationError('올바른 상품이 아닙니다.');
  const quantity = Number(params.quantity);
  if (!Number.isInteger(quantity) || quantity <= 0 || quantity > MAX_INVENTORY_QUANTITY) {
    throw validationError('수량은 1 이상의 정수여야 합니다.');
  }

  return withTransaction(async (session) => {
    const user = await User.findOne({ discordId: params.discordId }).session(session);
    if (!user) throw notFound('이용자를 찾을 수 없습니다.');

    let itemName: string;
    let entry = await Inventory.findOne({ userId: params.discordId, itemId: params.itemId }).session(session);
    const beforeQuantity = entry && entry.quantity > 0 ? entry.quantity : 0;

    if (params.mode === 'add') {
      const item = await ShopItem.findById(params.itemId).session(session);
      if (!item) throw notFound('상점 상품을 찾을 수 없습니다.');
      itemName = item.name;
      if (beforeQuantity + quantity > MAX_INVENTORY_QUANTITY) {
        throw validationError('보유 수량이 너무 많습니다.');
      }
      if (entry) {
        entry.quantity = beforeQuantity + quantity;
        entry.itemName = itemName;
        await entry.save({ session });
      } else {
        const [created] = await Inventory.create(
          [{ userId: params.discordId, itemId: item._id, itemName, quantity }],
          { session },
        );
        entry = created;
      }
    } else {
      if (!entry || beforeQuantity <= 0) throw notFound('인벤토리에 해당 상품이 없습니다.');
      if (beforeQuantity < quantity) {
        throw validationError(`보유 수량(${beforeQuantity}개)보다 많이 뺄 수 없습니다.`);
      }
      itemName = entry.itemName;
      const afterQuantity = beforeQuantity - quantity;
      if (afterQuantity === 0) {
        await Inventory.deleteOne({ _id: entry._id }, { session });
      } else {
        entry.quantity = afterQuantity;
        await entry.save({ session });
      }
    }

    const afterQuantity = params.mode === 'add' ? beforeQuantity + quantity : beforeQuantity - quantity;

    await writeAdminLog(
      {
        action: params.mode === 'add' ? 'inventory_add' : 'inventory_remove',
        category: 'admin',
        actor: 'admin',
        targetType: 'user',
        targetId: params.discordId,
        targetLabel: user.username,
        before: { itemId: params.itemId, itemName, quantity: beforeQuantity },
        after: { itemId: params.itemId, itemName, quantity: afterQuantity },
        reason: params.mode === 'add' ? '관리자 인벤토리 물품 추가' : '관리자 인벤토리 물품 제거',
        sessionId: params.ctx.sessionId,
        ip: params.ctx.ip,
      },
      session,
    );

    return {
      discordId: params.discordId,
      itemId: params.itemId,
      itemName,
      mode: params.mode,
      quantity: afterQuantity,
      changed: quantity,
    };
  });
}

export async function getUserTransactions(discordId: string, page = 1, limit = 10) {
  const safePage = Math.max(1, Math.trunc(page));
  const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 50);
  const [rows, total] = await Promise.all([
    TransactionModel.find({ userId: discordId })
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
    TransactionModel.countDocuments({ userId: discordId }),
  ]);
  return {
    items: rows.map((t) => ({
      id: String(t._id),
      type: t.type,
      amount: t.amount,
      balanceAfter: t.balanceAfter,
      reason: t.reason,
      metadata: t.metadata,
      createdAt: t.createdAt,
    })),
    total,
    page: safePage,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
  };
}

/** Public profile for another user (Discord /프로필). */
export async function getPublicProfile(discordId: string) {
  const user = await findUser(discordId);
  if (!user) {
    throw notFound('아직 Poke를 사용한 기록이 없는 이용자입니다.');
  }
  const holdings = await getUserHoldings(discordId);
  const stockValue = holdings.reduce((sum, h) => sum + h.marketValue, 0);
  const rankRow = await User.countDocuments({ balance: { $gt: user.balance } });
  return {
    discordId: user.discordId,
    username: user.username,
    displayName: user.displayName,
    avatarUrl: avatarUrl(user.discordId, user.avatar),
    balance: user.balance,
    stockValue,
    stockCount: holdings.length,
    totalAssets: user.balance + stockValue,
    balanceRank: rankRow + 1,
    holdings,
    joinedAt: user.createdAt,
    lastActivityAt: user.lastActivityAt,
  };
}

export async function getPortfolio(discordId: string) {
  const user = await findUser(discordId);
  const holdings = await getUserHoldings(discordId);
  const inventory = await getUserInventory(discordId);
  const stockValue = holdings.reduce((sum, h) => sum + h.marketValue, 0);
  const stockCost = holdings.reduce((sum, h) => sum + h.totalCost, 0);
  const balance = user?.balance ?? 0;
  return {
    balance,
    stockValue,
    stockCost,
    stockProfit: stockValue - stockCost,
    inventoryCount: inventory.reduce((sum, i) => sum + i.quantity, 0),
    totalAssets: balance + stockValue,
    holdings,
    inventory,
    hasUser: Boolean(user),
  };
}

export async function getGlobalEconomyTotals() {
  const [agg] = await User.aggregate([
    {
      $group: {
        _id: null,
        totalUsers: { $sum: 1 },
        circulating: { $sum: '$balance' },
        totalEarned: { $sum: '$totalEarned' },
        totalSpent: { $sum: '$totalSpent' },
      },
    },
  ]);
  return {
    totalUsers: (agg?.totalUsers as number) ?? 0,
    circulatingSupply: (agg?.circulating as number) ?? 0,
    totalIssued: (agg?.totalEarned as number) ?? 0,
    totalSpent: (agg?.totalSpent as number) ?? 0,
  };
}

export async function getGameStatsForAdmin() {
  return getGameStats();
}

export function isValidObjectId(value: string): boolean {
  return Types.ObjectId.isValid(value);
}

export type { IUser };
