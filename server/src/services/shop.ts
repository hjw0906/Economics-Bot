import { Types } from 'mongoose';
import { withTransaction } from '../database/transaction';
import { ShopItem, type IShopItem } from '../models/ShopItem';
import { Inventory } from '../models/Inventory';
import { PurchaseHistory } from '../models/PurchaseHistory';
import { User } from '../models/User';
import { TransactionModel } from '../models/Transaction';
import { ensureUser, assertNotDuplicate, MAX_POKE_AMOUNT, type DiscordProfile } from './ledger';
import { writeAdminLog, type RequestContext } from './logs';
import { badRequest, conflict, insufficientBalance, notFound, validationError } from '../utils/errors';
import { requireBoolean, requireInt, requireString } from '../utils/number';

export interface ShopItemInput {
  name?: unknown;
  description?: unknown;
  price?: unknown;
  imageUrl?: unknown;
  stock?: unknown;
  unlimited?: unknown;
  enabled?: unknown;
}

export function itemSnapshot(item: IShopItem) {
  return {
    id: item._id.toString(),
    name: item.name,
    description: item.description,
    price: item.price,
    imageUrl: item.imageUrl,
    stock: item.stock,
    unlimited: item.unlimited,
    enabled: item.enabled,
    soldCount: item.soldCount,
    createdAt: item.createdAt,
  };
}

function parseImageUrl(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  const url = requireString(value, '이미지 URL', { max: 1000 });
  if (!/^https?:\/\/.+/i.test(url)) throw validationError('이미지 URL은 http:// 또는 https://로 시작해야 합니다.');
  return url;
}

export async function listShopItems(options: { includeDisabled?: boolean } = {}): Promise<IShopItem[]> {
  const filter = options.includeDisabled ? {} : { enabled: true };
  return ShopItem.find(filter).sort({ createdAt: -1 });
}

export async function createShopItem(input: ShopItemInput, ctx: RequestContext): Promise<IShopItem> {
  const name = requireString(input.name, '상품명', { min: 1, max: 80 });
  const description = requireString(input.description, '상품 설명', { optional: true, max: 1000 });
  const price = requireInt(input.price, '상품 가격', 1, 1_000_000_000);
  const imageUrl = parseImageUrl(input.imageUrl);
  const unlimited = input.unlimited === undefined ? false : requireBoolean(input.unlimited, '무제한 판매 여부');
  const stock = unlimited ? 0 : requireInt(input.stock ?? 0, '재고', 0, 1_000_000_000);
  const enabled = input.enabled === undefined ? true : requireBoolean(input.enabled, '판매 여부');

  const item = await withTransaction(async (session) => {
    const [created] = await ShopItem.create([{ name, description, price, imageUrl, stock, unlimited, enabled }], { session });
    await writeAdminLog(
      {
        action: 'shop_create',
        category: 'admin',
        targetType: 'shop_item',
        targetId: created._id.toString(),
        targetLabel: created.name,
        before: null,
        after: itemSnapshot(created),
        reason: '상품 추가',
        sessionId: ctx.sessionId,
        ip: ctx.ip,
      },
      session,
    );
    return created;
  });
  return item;
}

export async function updateShopItem(id: string, input: ShopItemInput, ctx: RequestContext): Promise<IShopItem> {
  if (!Types.ObjectId.isValid(id)) throw badRequest('잘못된 상품 ID입니다.');
  return withTransaction(async (session) => {
    const item = await ShopItem.findById(id).session(session);
    if (!item) throw notFound('상품을 찾을 수 없습니다.');
    const before = itemSnapshot(item);
    if (input.name !== undefined) item.name = requireString(input.name, '상품명', { min: 1, max: 80 });
    if (input.description !== undefined) item.description = requireString(input.description, '상품 설명', { optional: true, max: 1000 });
    if (input.price !== undefined) item.price = requireInt(input.price, '상품 가격', 1, 1_000_000_000);
    if (input.imageUrl !== undefined) item.imageUrl = parseImageUrl(input.imageUrl);
    if (input.unlimited !== undefined) item.unlimited = requireBoolean(input.unlimited, '무제한 판매 여부');
    if (input.stock !== undefined) item.stock = requireInt(input.stock, '재고', 0, 1_000_000_000);
    if (input.enabled !== undefined) item.enabled = requireBoolean(input.enabled, '판매 여부');
    if (item.unlimited) item.stock = 0;
    await item.save({ session });
    await writeAdminLog(
      {
        action: 'shop_update',
        category: 'admin',
        targetType: 'shop_item',
        targetId: item._id.toString(),
        targetLabel: item.name,
        before,
        after: itemSnapshot(item),
        reason: '상품 수정',
        sessionId: ctx.sessionId,
        ip: ctx.ip,
      },
      session,
    );
    return item;
  });
}

export async function deleteShopItem(id: string, ctx: RequestContext): Promise<void> {
  if (!Types.ObjectId.isValid(id)) throw badRequest('잘못된 상품 ID입니다.');
  await withTransaction(async (session) => {
    const item = await ShopItem.findById(id).session(session);
    if (!item) throw notFound('상품을 찾을 수 없습니다.');
    const before = itemSnapshot(item);
    await ShopItem.deleteOne({ _id: item._id }).session(session);
    await writeAdminLog(
      {
        action: 'shop_delete',
        category: 'admin',
        targetType: 'shop_item',
        targetId: item._id.toString(),
        targetLabel: item.name,
        before,
        after: null,
        reason: '상품 삭제',
        sessionId: ctx.sessionId,
        ip: ctx.ip,
      },
      session,
    );
  });
}

export async function purchaseItem(params: {
  profile: DiscordProfile;
  itemId: string;
  quantity: unknown;
  requestKey?: string | null;
}) {
  const quantity = params.quantity === undefined || params.quantity === null ? 1 : requireInt(params.quantity, '수량', 1, 100);
  await ensureUser(params.profile);
  return withTransaction(async (session) => {
    await assertNotDuplicate(params.requestKey, session);
    const item = Types.ObjectId.isValid(params.itemId) ? await ShopItem.findById(params.itemId).session(session) : null;
    if (!item) throw notFound('상품을 찾을 수 없습니다.');
    if (!item.enabled) throw badRequest('현재 판매하지 않는 상품입니다.');
    if (!item.unlimited && item.stock < quantity) {
      throw badRequest(`재고가 부족합니다. 남은 재고: ${item.stock}개`);
    }
    const totalPrice = item.price * quantity;
    if (totalPrice > MAX_POKE_AMOUNT) throw badRequest('구매 금액이 너무 큽니다.');

    const now = new Date();
    // Atomic stock guard: match stock value and enabled flag so two buyers cannot oversell.
    const stockUpdate = await ShopItem.findOneAndUpdate(
      { _id: item._id, enabled: true, stock: item.stock, unlimited: item.unlimited },
      {
        $set: { stock: item.unlimited ? 0 : item.stock - quantity },
        $inc: { soldCount: quantity },
      },
      { new: true, session },
    );
    if (!stockUpdate) throw conflict('재고가 변경되었습니다. 다시 시도해 주세요.');

    const user = await User.findOneAndUpdate(
      { discordId: params.profile.discordId, balance: { $gte: totalPrice } },
      { $inc: { balance: -totalPrice, totalSpent: totalPrice }, $set: { lastActivityAt: now } },
      { new: true, session },
    );
    if (!user) {
      const existing = await User.findOne({ discordId: params.profile.discordId }).session(session);
      throw insufficientBalance(totalPrice, existing?.balance ?? 0);
    }

    await Inventory.findOneAndUpdate(
      { userId: params.profile.discordId, itemId: item._id },
      { $inc: { quantity }, $set: { itemName: item.name } },
      { upsert: true, new: true, session, setDefaultsOnInsert: true },
    );

    const [purchase] = await PurchaseHistory.create(
      [
        {
          userId: params.profile.discordId,
          itemId: item._id,
          itemName: item.name,
          imageUrl: item.imageUrl,
          unitPrice: item.price,
          quantity,
          totalPrice,
          createdAt: now,
        },
      ],
      { session },
    );

    const [transaction] = await TransactionModel.create(
      [
        {
          userId: params.profile.discordId,
          type: 'shop_purchase',
          amount: -totalPrice,
          balanceAfter: user.balance,
          reason: `${item.name} ${quantity}개 구매`,
          metadata: {
            itemId: item._id.toString(),
            itemName: item.name,
            quantity,
            unitPrice: item.price,
            totalPrice,
          },
          requestKey: params.requestKey ?? null,
          createdAt: now,
        },
      ],
      { session },
    );

    return {
      item: itemSnapshot(stockUpdate),
      quantity,
      unitPrice: item.price,
      totalPrice,
      balance: user.balance,
      purchaseId: purchase._id.toString(),
      transactionId: transaction._id.toString(),
    };
  });
}

export async function getUserInventory(discordId: string) {
  const rows = await Inventory.find({ userId: discordId, quantity: { $gt: 0 } }).sort({ updatedAt: -1 });
  if (rows.length === 0) return [];
  const items = await ShopItem.find({ _id: { $in: rows.map((r) => r.itemId) } });
  const map = new Map(items.map((i) => [i._id.toString(), i]));
  return rows.map((r) => {
    const item = map.get(r.itemId.toString());
    return {
      itemId: r.itemId.toString(),
      itemName: item?.name ?? r.itemName,
      quantity: r.quantity,
      imageUrl: item?.imageUrl ?? null,
      description: item?.description ?? '',
      price: item?.price ?? 0,
      acquiredAt: r.createdAt,
    };
  });
}

export async function getUserPurchases(discordId: string, page = 1, limit = 5) {
  const safePage = Math.max(1, Math.trunc(page));
  const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 50);
  const [rows, total] = await Promise.all([
    PurchaseHistory.find({ userId: discordId })
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit),
    PurchaseHistory.countDocuments({ userId: discordId }),
  ]);
  return {
    items: rows.map((r) => ({
      id: r._id.toString(),
      itemId: r.itemId.toString(),
      itemName: r.itemName,
      imageUrl: r.imageUrl,
      unitPrice: r.unitPrice,
      quantity: r.quantity,
      totalPrice: r.totalPrice,
      createdAt: r.createdAt,
    })),
    total,
    page: safePage,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
  };
}
