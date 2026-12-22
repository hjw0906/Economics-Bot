import { Types } from 'mongoose';
import { withTransaction } from '../database/transaction';
import { Stock, type IStock } from '../models/Stock';
import { StockHolding } from '../models/StockHolding';
import { StockPriceHistory } from '../models/StockPriceHistory';
import { User } from '../models/User';
import { TransactionModel } from '../models/Transaction';
import { ensureUser, assertNotDuplicate, MAX_POKE_AMOUNT, type DiscordProfile } from './ledger';
import { writeAdminLog, type RequestContext } from './logs';
import { getSystemSettings } from './settings';
import { AppError, badRequest, conflict, insufficientBalance, notFound, validationError } from '../utils/errors';
import { requireBoolean, requireInt, requireNumber, requireString, roundTo } from '../utils/number';
import { secureRandomFloat } from '../utils/random';
import { STOCK_PRICE_TYPES, type StockPriceType } from '../config/constants';
import { logger, errorMeta } from '../utils/logger';

const SYMBOL_PATTERN = /^[A-Z0-9]{2,12}$/;

function parsePriceType(value: unknown, fallback?: StockPriceType): StockPriceType {
  if (value === undefined && fallback) return fallback;
  if (typeof value !== 'string' || !STOCK_PRICE_TYPES.includes(value as StockPriceType)) {
    throw validationError('가격 변동 유형은 up, down, normal 중 하나여야 합니다.');
  }
  return value as StockPriceType;
}

export interface StockInput {
  name?: unknown;
  symbol?: unknown;
  description?: unknown;
  currentPrice?: unknown;
  priceType?: unknown;
  volatility?: unknown;
  minPrice?: unknown;
  maxPrice?: unknown;
  enabled?: unknown;
  priceEnabled?: unknown;
}

export function stockSnapshot(stock: IStock, includeId = true) {
  return {
    ...(includeId ? { id: stock._id.toString() } : {}),
    name: stock.name,
    symbol: stock.symbol,
    description: stock.description,
    currentPrice: stock.currentPrice,
    previousPrice: stock.previousPrice,
    changeRate: stock.changeRate,
    priceType: stock.priceType,
    volatility: stock.volatility,
    minPrice: stock.minPrice,
    maxPrice: stock.maxPrice,
    enabled: stock.enabled,
    priceEnabled: stock.priceEnabled,
    lastPriceUpdatedAt: stock.lastPriceUpdatedAt,
    createdAt: stock.createdAt,
  };
}

export async function listStocks(options: { includeDisabled?: boolean } = {}): Promise<IStock[]> {
  const filter = options.includeDisabled ? {} : { enabled: true };
  return Stock.find(filter).sort({ symbol: 1 });
}

export async function findStock(idOrSymbol: string): Promise<IStock | null> {
  if (Types.ObjectId.isValid(idOrSymbol)) {
    const byId = await Stock.findById(idOrSymbol);
    if (byId) return byId;
  }
  return Stock.findOne({ symbol: idOrSymbol.toUpperCase() });
}

export async function createStock(input: StockInput, ctx: RequestContext): Promise<IStock> {
  const name = requireString(input.name, '종목명', { min: 1, max: 60 });
  const symbol = requireString(input.symbol, '종목 코드', { min: 2, max: 12 }).toUpperCase();
  if (!SYMBOL_PATTERN.test(symbol)) throw validationError('종목 코드는 영문 대문자와 숫자 2~12자로 입력하세요.');
  const description = requireString(input.description, '종목 설명', { optional: true, max: 500 });
  const currentPrice = requireInt(input.currentPrice, '현재 가격', 1, 1_000_000_000);
  const priceType = parsePriceType(input.priceType ?? 'normal');
  const volatility = requireNumber(input.volatility ?? 5, '가격 변동 범위(%)', 0, 100);
  const minPrice = requireInt(input.minPrice ?? Math.max(1, Math.floor(currentPrice * 0.5)), '최소 가격', 1, 1_000_000_000);
  const maxPrice = requireInt(input.maxPrice ?? Math.max(currentPrice * 2, minPrice), '최대 가격', 1, 1_000_000_000);
  if (minPrice > maxPrice) throw validationError('최소 가격은 최대 가격보다 클 수 없습니다.');
  if (currentPrice < minPrice || currentPrice > maxPrice) {
    throw validationError('현재 가격은 최소 가격과 최대 가격 사이여야 합니다.');
  }
  const enabled = input.enabled === undefined ? true : requireBoolean(input.enabled, '종목 활성화 여부');
  const priceEnabled = input.priceEnabled === undefined ? true : requireBoolean(input.priceEnabled, '가격 변동 활성화 여부');

  if (await Stock.exists({ symbol })) {
    throw conflict(`종목 코드 ${symbol}이(가) 이미 존재합니다.`);
  }

  const stock = await withTransaction(async (session) => {
    const created = await Stock.create(
      [
        {
          name,
          symbol,
          description,
          currentPrice,
          previousPrice: currentPrice,
          changeRate: 0,
          priceType,
          volatility,
          minPrice,
          maxPrice,
          enabled,
          priceEnabled,
          lastPriceUpdatedAt: new Date(),
        },
      ],
      { session },
    );
    await StockPriceHistory.create(
      [
        {
          stockId: created[0]._id,
          symbol,
          previousPrice: currentPrice,
          newPrice: currentPrice,
          changeRate: 0,
          changedAt: new Date(),
        },
      ],
      { session },
    );
    await writeAdminLog(
      {
        action: 'stock_create',
        category: 'admin',
        targetType: 'stock',
        targetId: created[0]._id.toString(),
        targetLabel: `${name} (${symbol})`,
        before: null,
        after: stockSnapshot(created[0]),
        reason: '종목 추가',
        sessionId: ctx.sessionId,
        ip: ctx.ip,
      },
      session,
    );
    return created[0];
  });
  return stock;
}

export async function updateStock(id: string, input: StockInput, ctx: RequestContext): Promise<IStock> {
  if (!Types.ObjectId.isValid(id)) throw badRequest('잘못된 종목 ID입니다.');
  return withTransaction(async (session) => {
    const stock = await Stock.findById(id).session(session);
    if (!stock) throw notFound('종목을 찾을 수 없습니다.');
    const before = stockSnapshot(stock);

    if (input.name !== undefined) stock.name = requireString(input.name, '종목명', { min: 1, max: 60 });
    if (input.description !== undefined) stock.description = requireString(input.description, '종목 설명', { optional: true, max: 500 });
    if (input.priceType !== undefined) stock.priceType = parsePriceType(input.priceType);
    if (input.volatility !== undefined) stock.volatility = requireNumber(input.volatility, '가격 변동 범위(%)', 0, 100);
    if (input.minPrice !== undefined) stock.minPrice = requireInt(input.minPrice, '최소 가격', 1, 1_000_000_000);
    if (input.maxPrice !== undefined) stock.maxPrice = requireInt(input.maxPrice, '최대 가격', 1, 1_000_000_000);
    if (input.enabled !== undefined) stock.enabled = requireBoolean(input.enabled, '종목 활성화 여부');
    if (input.priceEnabled !== undefined) stock.priceEnabled = requireBoolean(input.priceEnabled, '가격 변동 활성화 여부');
    if (stock.minPrice > stock.maxPrice) throw validationError('최소 가격은 최대 가격보다 클 수 없습니다.');
    if (stock.currentPrice < stock.minPrice || stock.currentPrice > stock.maxPrice) {
      throw validationError('현재 가격이 최소/최대 가격 범위를 벗어납니다. 먼저 범위를 조정하세요.');
    }
    await stock.save({ session });

    const after = stockSnapshot(stock);
    await writeAdminLog(
      {
        action: 'stock_update',
        category: 'admin',
        targetType: 'stock',
        targetId: stock._id.toString(),
        targetLabel: `${stock.name} (${stock.symbol})`,
        before,
        after,
        reason: '종목 수정',
        sessionId: ctx.sessionId,
        ip: ctx.ip,
      },
      session,
    );
    return stock;
  });
}

export async function deleteStock(id: string, ctx: RequestContext): Promise<void> {
  if (!Types.ObjectId.isValid(id)) throw badRequest('잘못된 종목 ID입니다.');
  await withTransaction(async (session) => {
    const stock = await Stock.findById(id).session(session);
    if (!stock) throw notFound('종목을 찾을 수 없습니다.');
    const held = await StockHolding.exists({ stockId: stock._id, quantity: { $gt: 0 } }).session(session);
    if (held) {
      throw conflict('이 종목을 보유한 이용자가 있어 삭제할 수 없습니다. 대신 종목을 비활성화하세요.');
    }
    const before = stockSnapshot(stock);
    await StockHolding.deleteMany({ stockId: stock._id }).session(session);
    await StockPriceHistory.deleteMany({ stockId: stock._id }).session(session);
    await Stock.deleteOne({ _id: stock._id }).session(session);
    await writeAdminLog(
      {
        action: 'stock_delete',
        category: 'admin',
        targetType: 'stock',
        targetId: stock._id.toString(),
        targetLabel: `${stock.name} (${stock.symbol})`,
        before,
        after: null,
        reason: '종목 삭제',
        sessionId: ctx.sessionId,
        ip: ctx.ip,
      },
      session,
    );
  });
}

export async function buyStock(params: {
  profile: DiscordProfile;
  stockId: string;
  quantity: unknown;
  requestKey?: string | null;
}) {
  const quantity = requireInt(params.quantity, '수량', 1, 1_000_000);
  await ensureUser(params.profile);
  return withTransaction(async (session) => {
    await assertNotDuplicate(params.requestKey, session);
    const stock = Types.ObjectId.isValid(params.stockId) ? await Stock.findById(params.stockId).session(session) : null;
    if (!stock) throw notFound('종목을 찾을 수 없습니다.');
    if (!stock.enabled) throw badRequest('현재 거래할 수 없는 종목입니다.');
    const price = stock.currentPrice;
    const totalCost = price * quantity;
    if (totalCost > MAX_POKE_AMOUNT) throw badRequest('거래 금액이 너무 큽니다.');

    const now = new Date();
    const user = await User.findOneAndUpdate(
      { discordId: params.profile.discordId, balance: { $gte: totalCost } },
      { $inc: { balance: -totalCost, totalSpent: totalCost }, $set: { lastActivityAt: now } },
      { new: true, session },
    );
    if (!user) {
      const existing = await User.findOne({ discordId: params.profile.discordId }).session(session);
      throw insufficientBalance(totalCost, existing?.balance ?? 0);
    }

    const holding = await StockHolding.findOne({ userId: params.profile.discordId, stockId: stock._id }).session(session);
    if (holding) {
      const newQuantity = holding.quantity + quantity;
      const newTotalCost = holding.totalCost + totalCost;
      holding.quantity = newQuantity;
      holding.totalCost = newTotalCost;
      holding.averagePrice = roundTo(newTotalCost / newQuantity, 4);
      holding.symbol = stock.symbol;
      await holding.save({ session });
    } else {
      await StockHolding.create(
        [
          {
            userId: params.profile.discordId,
            stockId: stock._id,
            symbol: stock.symbol,
            quantity,
            averagePrice: price,
            totalCost,
          },
        ],
        { session },
      );
    }

    const [transaction] = await TransactionModel.create(
      [
        {
          userId: params.profile.discordId,
          type: 'stock_buy',
          amount: -totalCost,
          balanceAfter: user.balance,
          reason: `${stock.name} ${quantity}주 구매`,
          metadata: {
            stockId: stock._id.toString(),
            symbol: stock.symbol,
            name: stock.name,
            quantity,
            price,
            totalCost,
          },
          requestKey: params.requestKey ?? null,
          createdAt: now,
        },
      ],
      { session },
    );

    return {
      stock: stockSnapshot(stock),
      symbol: stock.symbol,
      name: stock.name,
      quantity,
      price,
      totalCost,
      balance: user.balance,
      transactionId: transaction._id.toString(),
    };
  });
}

export async function sellStock(params: {
  profile: DiscordProfile;
  stockId: string;
  quantity: unknown;
  requestKey?: string | null;
}) {
  const quantity = requireInt(params.quantity, '수량', 1, 1_000_000);
  await ensureUser(params.profile);
  return withTransaction(async (session) => {
    await assertNotDuplicate(params.requestKey, session);
    const stock = Types.ObjectId.isValid(params.stockId) ? await Stock.findById(params.stockId).session(session) : null;
    if (!stock) throw notFound('종목을 찾을 수 없습니다.');
    if (!stock.enabled) throw badRequest('현재 거래할 수 없는 종목입니다.');

    const holding = await StockHolding.findOne({ userId: params.profile.discordId, stockId: stock._id }).session(session);
    if (!holding || holding.quantity < quantity) {
      throw badRequest(`보유 수량이 부족합니다. 보유: ${holding?.quantity ?? 0}주`);
    }

    const price = stock.currentPrice;
    const proceeds = price * quantity;
    const averagePrice = holding.averagePrice;
    const realizedProfit = Math.round(proceeds - averagePrice * quantity);
    const now = new Date();

    if (holding.quantity === quantity) {
      await StockHolding.deleteOne({ _id: holding._id }).session(session);
    } else {
      const newQuantity = holding.quantity - quantity;
      holding.quantity = newQuantity;
      holding.totalCost = roundTo(averagePrice * newQuantity, 2);
      await holding.save({ session });
    }

    const user = await User.findOneAndUpdate(
      { discordId: params.profile.discordId },
      { $inc: { balance: proceeds, totalEarned: proceeds }, $set: { lastActivityAt: now } },
      { new: true, session },
    );
    if (!user) throw notFound('이용자를 찾을 수 없습니다.');

    const [transaction] = await TransactionModel.create(
      [
        {
          userId: params.profile.discordId,
          type: 'stock_sell',
          amount: proceeds,
          balanceAfter: user.balance,
          reason: `${stock.name} ${quantity}주 판매`,
          metadata: {
            stockId: stock._id.toString(),
            symbol: stock.symbol,
            name: stock.name,
            quantity,
            price,
            proceeds,
            averagePrice,
            realizedProfit,
          },
          requestKey: params.requestKey ?? null,
          createdAt: now,
        },
      ],
      { session },
    );

    return {
      stock: stockSnapshot(stock),
      symbol: stock.symbol,
      name: stock.name,
      quantity,
      price,
      proceeds,
      realizedProfit,
      balance: user.balance,
      transactionId: transaction._id.toString(),
    };
  });
}

export async function getUserHoldings(discordId: string) {
  const holdings = await StockHolding.find({ userId: discordId, quantity: { $gt: 0 } }).sort({ symbol: 1 });
  if (holdings.length === 0) return [];
  const stocks = await Stock.find({ _id: { $in: holdings.map((h) => h.stockId) } });
  const stockMap = new Map(stocks.map((s) => [s._id.toString(), s]));
  return holdings.map((h) => {
    const s = stockMap.get(h.stockId.toString());
    const currentPrice = s?.currentPrice ?? 0;
    const marketValue = currentPrice * h.quantity;
    const profit = Math.round(marketValue - h.totalCost);
    return {
      stockId: h.stockId.toString(),
      symbol: h.symbol,
      name: s?.name ?? h.symbol,
      quantity: h.quantity,
      averagePrice: roundTo(h.averagePrice, 2),
      totalCost: Math.round(h.totalCost),
      currentPrice,
      marketValue,
      profit,
      profitRate: h.totalCost > 0 ? roundTo((profit / h.totalCost) * 100, 2) : 0,
      enabled: s?.enabled ?? false,
    };
  });
}

export async function getStockRanking(limit = 10, sort: 'stockValue' | 'profitRate' = 'stockValue') {
  const safeLimit = Math.min(Math.max(limit, 1), 100);
  const rows = await StockHolding.aggregate([
    {
      $lookup: {
        from: 'stocks',
        localField: 'stockId',
        foreignField: '_id',
        as: 'stock',
      },
    },
    { $unwind: '$stock' },
    {
      $group: {
        _id: '$userId',
        stockValue: { $sum: { $multiply: ['$quantity', '$stock.currentPrice'] } },
        stockCost: { $sum: '$totalCost' },
        holdingsCount: { $sum: 1 },
      },
    },
    {
      $lookup: {
        from: 'users',
        localField: '_id',
        foreignField: 'discordId',
        as: 'user',
      },
    },
    { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
    {
      $addFields: {
        username: { $ifNull: ['$user.username', '알 수 없음'] },
        displayName: { $ifNull: ['$user.displayName', null] },
        avatar: { $ifNull: ['$user.avatar', null] },
        balance: { $ifNull: ['$user.balance', 0] },
        profit: { $round: [{ $subtract: ['$stockValue', '$stockCost'] }, 0] },
        profitRate: {
          $cond: [
            { $gt: ['$stockCost', 0] },
            { $round: [{ $multiply: [{ $divide: [{ $subtract: ['$stockValue', '$stockCost'] }, '$stockCost'] }, 100] }, 2] },
            0,
          ],
        },
      },
    },
    { $match: { stockValue: { $gt: 0 } } },
    { $sort: sort === 'profitRate' ? { profitRate: -1, stockValue: -1 } : { stockValue: -1 } },
    { $limit: safeLimit },
  ]);
  return rows.map((r) => ({
    userId: r._id as string,
    username: r.username as string,
    displayName: r.displayName as string | null,
    avatar: r.avatar as string | null,
    stockValue: Math.round(r.stockValue),
    stockCost: Math.round(r.stockCost),
    profit: r.profit as number,
    profitRate: r.profitRate as number,
    holdingsCount: r.holdingsCount as number,
    balance: r.balance as number,
    totalAssets: Math.round(r.stockValue + (r.balance as number)),
  }));
}

/** Computes the next price using the stock's price type and volatility. Uses a secure RNG. */
export function computeNextPrice(
  stock: Pick<IStock, 'currentPrice' | 'priceType' | 'volatility' | 'minPrice' | 'maxPrice'>,
  rng: () => number = secureRandomFloat,
): { nextPrice: number; movePercent: number } {
  const vol = stock.volatility;
  let minMove: number;
  let maxMove: number;
  if (stock.priceType === 'up') {
    minMove = -vol * 0.3;
    maxMove = vol;
  } else if (stock.priceType === 'down') {
    minMove = -vol;
    maxMove = vol * 0.3;
  } else {
    minMove = -vol;
    maxMove = vol;
  }
  const r = Math.min(Math.max(rng(), 0), 0.999999999);
  const movePercent = minMove + r * (maxMove - minMove);
  let nextPrice = Math.round(stock.currentPrice * (1 + movePercent / 100));
  nextPrice = Math.max(1, Math.min(stock.maxPrice, Math.max(stock.minPrice, nextPrice)));
  return { nextPrice, movePercent: roundTo(movePercent, 4) };
}

/** Runs one price update tick for all enabled stocks. */
export async function tickStockPrices(): Promise<{ updated: number }> {
  const settings = await getSystemSettings();
  if (!settings.stockPriceChangeEnabled) return { updated: 0 };

  const stocks = await Stock.find({ enabled: true, priceEnabled: true });
  let updated = 0;
  for (const candidate of stocks) {
    try {
      const changed = await withTransaction(async (session) => {
        const stock = await Stock.findById(candidate._id).session(session);
        if (!stock || !stock.enabled || !stock.priceEnabled) return false;
        const { nextPrice } = computeNextPrice(stock);
        const previousPrice = stock.currentPrice;
        const changeRate = roundTo(((nextPrice - previousPrice) / previousPrice) * 100, 2);
        const now = new Date();
        stock.previousPrice = previousPrice;
        stock.currentPrice = nextPrice;
        stock.changeRate = changeRate;
        stock.lastPriceUpdatedAt = now;
        await stock.save({ session });
        await StockPriceHistory.create(
          [
            {
              stockId: stock._id,
              symbol: stock.symbol,
              previousPrice,
              newPrice: nextPrice,
              changeRate,
              changedAt: now,
            },
          ],
          { session },
        );
        return true;
      });
      if (changed) updated += 1;
    } catch (err) {
      logger.error(`Stock price tick failed for ${candidate.symbol}`, errorMeta(err));
    }
  }
  await settings.updateOne({ $set: { lastStockUpdateAt: new Date() } });
  return { updated };
}

export async function getStockPriceHistory(stockId: string, range: '24h' | '7d' | '30d' | 'all' = '7d', limit = 2000) {
  if (!Types.ObjectId.isValid(stockId)) throw badRequest('잘못된 종목 ID입니다.');
  const filter: Record<string, unknown> = { stockId: new Types.ObjectId(stockId) };
  const now = Date.now();
  const ranges: Record<string, number> = { '24h': 86400000, '7d': 7 * 86400000, '30d': 30 * 86400000 };
  if (range in ranges) filter.changedAt = { $gte: new Date(now - ranges[range]) };
  const rows = await StockPriceHistory.find(filter).sort({ changedAt: 1 }).limit(Math.min(limit, 5000));
  return rows.map((r) => ({
    previousPrice: r.previousPrice,
    newPrice: r.newPrice,
    changeRate: r.changeRate,
    changedAt: r.changedAt,
  }));
}

export async function validateStockDeleteGuard(stockId: string): Promise<void> {
  const held = await StockHolding.exists({ stockId, quantity: { $gt: 0 } });
  if (held) throw new AppError(409, 'CONFLICT', '보유 중인 이용자가 있습니다.');
}
