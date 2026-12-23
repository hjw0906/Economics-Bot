import './env-setup';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import mongoose from 'mongoose';
import { env } from '../src/config/env';
import { connectDatabase, disconnectDatabase } from '../src/database/connect';
import { AdminAccountModel } from '../src/models/AdminAccount';
import { AdminSessionModel } from '../src/models/AdminSession';
import { AdminLog } from '../src/models/AdminLog';
import { TransactionModel } from '../src/models/Transaction';
import { User } from '../src/models/User';
import { Stock } from '../src/models/Stock';
import { StockHolding } from '../src/models/StockHolding';
import { StockPriceHistory } from '../src/models/StockPriceHistory';
import { ShopItem } from '../src/models/ShopItem';
import { Inventory } from '../src/models/Inventory';
import { PurchaseHistory } from '../src/models/PurchaseHistory';
import { GameModel } from '../src/models/Game';
import { GameHistory } from '../src/models/GameHistory';
import { GamblingSettingsModel } from '../src/models/GamblingSettings';
import { BackupModel } from '../src/models/Backup';
import {
  initAdminAccount,
  loginAdmin,
  authenticateAdmin,
  logoutAdmin,
  changeAdminPassword,
} from '../src/services/auth';
import { ensureUser, transferPoke } from '../src/services/ledger';
import {
  adminAdjustBalance,
  getRanking,
  getUserDetail,
  listUsers,
  getGlobalEconomyTotals,
} from '../src/services/users';
import { processChatMessage, clearSpamCache, updateChatRewardSettings } from '../src/services/chatReward';
import {
  createStock,
  buyStock,
  sellStock,
  tickStockPrices,
  computeNextPrice,
  updateStock,
  deleteStock,
  getStockPriceHistory,
  getUserHoldings,
} from '../src/services/stocks';
import { createShopItem, purchaseItem, updateShopItem, getUserInventory, deleteShopItem } from '../src/services/shop';
import {
  ensureDefaultGames,
  playGame,
  updateGame,
  createGame,
  deleteGame,
  getGameStats,
  listGameHistory,
} from '../src/services/games';
import {
  updateGamblingSettings,
  quoteGamble,
  executeGamble,
  computeBoostCost,
  computeBoostedProbability,
} from '../src/services/gambling';
import { getChatRewardSettings, getGamblingSettings, getSystemSettings } from '../src/services/settings';
import { getDashboardOverview } from '../src/services/dashboard';
import { createBackup, listBackups, downloadBackup, deleteBackup } from '../src/services/backups';
import { createApp } from '../src/api/app';
import { AppError } from '../src/utils/errors';

const ctx = { sessionId: 'test-session-0001', ip: '127.0.0.1' };
const profileA = { discordId: '100000000000000001', username: 'alice', displayName: 'Alice', avatar: null };
const profileB = { discordId: '100000000000000002', username: 'bob', displayName: 'Bob', avatar: null };

let server: http.Server;
let baseUrl = '';
let adminPassword = 'AdminPass123';

async function apiCall(
  method: string,
  path: string,
  options: { cookie?: string; csrf?: string; body?: unknown } = {},
): Promise<{ status: number; json: any; text: string; headers: Headers }> {
  const headers: Record<string, string> = {};
  if (options.cookie) headers.cookie = options.cookie;
  if (options.csrf) headers['x-csrf-token'] = options.csrf;
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, json, text, headers: res.headers };
}

async function expectAppError(promise: Promise<unknown>, code: string): Promise<AppError> {
  try {
    await promise;
    assert.fail(`Expected AppError ${code}, but the call succeeded`);
  } catch (err) {
    assert.ok(err instanceof AppError, `Expected AppError, got ${String(err)}`);
    assert.equal(err.code, code);
    return err;
  }
}

async function httpLogin(username = 'admin', password = adminPassword) {
  const res = await apiCall('POST', '/api/auth/login', { body: { username, password } });
  assert.equal(res.status, 200, `login failed: ${res.text}`);
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [res.headers.get('set-cookie') ?? ''];
  const cookieHeader = setCookies[0];
  const cookie = cookieHeader.split(';')[0];
  return { cookie, cookieHeader, csrf: res.json.csrfToken as string, json: res.json };
}

before(async () => {
  const tmp = await mongoose.createConnection(env.mongodbUri).asPromise();
  await tmp.dropDatabase();
  await tmp.close();

  await connectDatabase(env.mongodbUri);
  await initAdminAccount();
  await ensureDefaultGames();
  await Promise.all([getChatRewardSettings(), getGamblingSettings(), getSystemSettings()]);

  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Server address unavailable');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await disconnectDatabase();
});

test('admin account: created once from env, login works, sessions are independent', async () => {
  assert.equal(await AdminAccountModel.countDocuments({}), 1);
  await initAdminAccount();
  assert.equal(await AdminAccountModel.countDocuments({}), 1);

  const first = await loginAdmin({ username: 'admin', password: adminPassword, ip: '127.0.0.1', userAgent: 'test' });
  const second = await loginAdmin({ username: 'admin', password: adminPassword, ip: '127.0.0.1', userAgent: 'test' });
  assert.notEqual(first.session.sessionId, second.session.sessionId);
  assert.notEqual(first.token, second.token);

  const s1 = await authenticateAdmin(first.token);
  const s2 = await authenticateAdmin(second.token);
  assert.ok(s1 && s2);
  assert.equal(s1!.sessionId, first.session.sessionId);
  assert.equal(s2!.sessionId, second.session.sessionId);

  // Logging out one session must not end the other session.
  await logoutAdmin(s1!, '127.0.0.1');
  assert.equal(await authenticateAdmin(first.token), null);
  assert.ok(await authenticateAdmin(second.token));

  await expectAppError(
    loginAdmin({ username: 'admin', password: 'wrong-password', ip: '10.9.9.9', userAgent: 'test' }),
    'INVALID_CREDENTIALS',
  );
  assert.equal(await authenticateAdmin('not-a-real-token'), null);
  const expired = await AdminSessionModel.findOne({ sessionId: second.session.sessionId });
  assert.ok(expired && expired.expiresAt.getTime() > Date.now());
});

test('password change validates current password and stores a bcrypt hash', async () => {
  const login = await loginAdmin({ username: 'admin', password: adminPassword, ip: '127.0.0.1', userAgent: 'test' });
  await expectAppError(
    changeAdminPassword({ session: login.session, currentPassword: 'nope', newPassword: 'NewPass1234', ip: '127.0.0.1' }),
    'INVALID_CURRENT_PASSWORD',
  );
  await changeAdminPassword({ session: login.session, currentPassword: adminPassword, newPassword: 'NewPass1234', ip: '127.0.0.1' });
  adminPassword = 'NewPass1234';
  const account = await AdminAccountModel.findOne({});
  assert.ok(account);
  assert.match(account!.passwordHash, /^\$2[aby]\$/);
  assert.ok(account!.passwordChangedAt);
  await expectAppError(
    loginAdmin({ username: 'admin', password: 'AdminPass123', ip: '127.0.0.1', userAgent: 'test' }),
    'INVALID_CREDENTIALS',
  );
  await loginAdmin({ username: 'admin', password: adminPassword, ip: '127.0.0.1', userAgent: 'test' });
});

test('admin grant and deduct update balance, transaction, and admin log atomically', async () => {
  await ensureUser(profileA);
  await ensureUser(profileB);
  const granted = await adminAdjustBalance({ discordId: profileA.discordId, type: 'grant', amount: 10000, reason: 'initial test grant', ctx });
  assert.equal(granted.balance, 10000);

  const deducted = await adminAdjustBalance({ discordId: profileA.discordId, type: 'deduct', amount: 1500, reason: 'test deduct', ctx });
  assert.equal(deducted.balance, 8500);

  const err = await expectAppError(
    adminAdjustBalance({ discordId: profileA.discordId, type: 'deduct', amount: 999999, reason: 'too much', ctx }),
    'INSUFFICIENT_BALANCE',
  );
  assert.equal(err.status, 400);

  const user = await User.findOne({ discordId: profileA.discordId });
  assert.equal(user?.balance, 8500);
  assert.equal(user?.totalEarned, 10000);
  assert.equal(user?.totalSpent, 1500);

  const txs = await TransactionModel.find({ userId: profileA.discordId }).sort({ createdAt: 1 });
  assert.equal(txs.length, 2);
  assert.equal(txs[0].type, 'admin_grant');
  assert.equal(txs[0].amount, 10000);
  assert.equal(txs[1].type, 'admin_deduct');
  assert.equal(txs[1].amount, -1500);
  assert.equal(txs[1].balanceAfter, 8500);

  const logs = await AdminLog.find({ action: 'admin_grant', targetId: profileA.discordId });
  assert.equal(logs.length, 1);
  assert.equal(logs[0].sessionId, ctx.sessionId);
  assert.equal(logs[0].reason, 'initial test grant');
  assert.deepEqual(logs[0].before, { balance: 0, totalEarned: 0, totalSpent: 0 });
  assert.equal((logs[0].after as any).balance, 10000);

  await expectAppError(
    adminAdjustBalance({ discordId: profileA.discordId, type: 'grant', amount: 10, reason: '   ', ctx }),
    'VALIDATION_ERROR',
  );
});

test('chat reward: grants base reward, blocks duplicates, cooldown, short and excluded messages', async () => {
  await updateChatRewardSettings(
    {
      enabled: true,
      rewardAmount: 20,
      cooldownSeconds: 60,
      bonusChance: 0,
      minMessageLength: 5,
      excludedChannelIds: ['channel-excluded'],
      excludedRoleIds: ['role-excluded'],
    },
    ctx,
  );
  clearSpamCache();

  const before = (await User.findOne({ discordId: profileA.discordId }))?.balance ?? 0;
  const r1 = await processChatMessage({
    messageId: 'msg-1',
    profile: profileA,
    channelId: 'channel-ok',
    roleIds: ['role-ok'],
    content: '안녕하세요 반갑습니다',
  });
  assert.equal(r1.rewarded, true);
  assert.equal(r1.base, 20);
  assert.equal(r1.total, 20);
  assert.equal(r1.balance, before + 20);

  // Duplicate processing of the same Discord message id must not double-credit.
  const dup = await processChatMessage({
    messageId: 'msg-1',
    profile: profileA,
    channelId: 'channel-ok',
    roleIds: [],
    content: '안녕하세요 반갑습니다',
  });
  assert.equal(dup.rewarded, false);

  // Cooldown blocks the next message.
  const cool = await processChatMessage({ messageId: 'msg-2', profile: profileA, channelId: 'channel-ok', roleIds: [], content: '다른 내용의 채팅입니다' });
  assert.equal(cool.rewarded, false);
  assert.equal(cool.reason, 'cooldown');

  // Short, excluded channel, excluded role are skipped.
  const short = await processChatMessage({ messageId: 'msg-3', profile: profileB, channelId: 'channel-ok', roleIds: [], content: 'hi' });
  assert.equal(short.rewarded, false);
  assert.equal(short.reason, 'too_short');
  const excludedChannel = await processChatMessage({ messageId: 'msg-4', profile: profileB, channelId: 'channel-excluded', roleIds: [], content: '충분히 긴 메시지입니다' });
  assert.equal(excludedChannel.rewarded, false);
  assert.equal(excludedChannel.reason, 'excluded_channel');
  const excludedRole = await processChatMessage({ messageId: 'msg-5', profile: profileB, channelId: 'channel-ok', roleIds: ['role-excluded'], content: '충분히 긴 메시지입니다' });
  assert.equal(excludedRole.rewarded, false);
  assert.equal(excludedRole.reason, 'excluded_role');

  // Repeated spam message (same content) is blocked even after cooldown.
  await User.updateOne({ discordId: profileA.discordId }, { $set: { lastChatRewardAt: new Date(Date.now() - 120000) } });
  const spam = await processChatMessage({ messageId: 'msg-6', profile: profileA, channelId: 'channel-ok', roleIds: [], content: '안녕하세요   반갑습니다!!!' });
  assert.equal(spam.rewarded, false);
  assert.equal(spam.reason, 'duplicate_message');

  // Bonus reward path (100% chance) adds a second transaction row.
  await updateChatRewardSettings({ bonusChance: 100, bonusMin: 5, bonusMax: 5, cooldownSeconds: 0 }, ctx);
  clearSpamCache();
  const bonus = await processChatMessage({ messageId: 'msg-7', profile: profileB, channelId: 'channel-ok', roleIds: [], content: '추가 보상이 적용되는 메시지' });
  assert.equal(bonus.rewarded, true);
  assert.equal(bonus.base, 20);
  assert.equal(bonus.bonus, 5);
  assert.equal(bonus.total, 25);
  const txB = await TransactionModel.find({ userId: profileB.discordId });
  assert.equal(txB.length, 2);
  const baseTx = txB.find((t) => t.type === 'chat_reward');
  const bonusTx = txB.find((t) => t.type === 'chat_bonus');
  assert.ok(baseTx && bonusTx);
  assert.equal(baseTx!.amount, 20);
  assert.equal(baseTx!.balanceAfter, 20);
  assert.equal(bonusTx!.amount, 5);
  assert.equal(bonusTx!.balanceAfter, 25);

  // Disabled feature grants nothing.
  await updateChatRewardSettings({ enabled: false }, ctx);
  const off = await processChatMessage({ messageId: 'msg-8', profile: profileB, channelId: 'channel-ok', roleIds: [], content: '기능 비활성화 상태 메시지' });
  assert.equal(off.rewarded, false);
  assert.equal(off.reason, 'disabled');

  // Restore defaults for later tests.
  await updateChatRewardSettings({ enabled: true, bonusChance: 0, cooldownSeconds: 0, excludedChannelIds: [], excludedRoleIds: [] }, ctx);
});

test('stocks: buy, sell, duplicate request, oversell and concurrent buy safety', async () => {
  const stock = await createStock(
    {
      name: '테스트 전자',
      symbol: 'TELEC',
      description: '테스트 종목',
      currentPrice: 1000,
      priceType: 'up',
      volatility: 5,
      minPrice: 500,
      maxPrice: 5000,
      enabled: true,
      priceEnabled: true,
    },
    ctx,
  );
  // Balance of A is 8500 + chat reward 20 = 8520.
  const beforeBuy = (await User.findOne({ discordId: profileA.discordId }))!.balance;
  const bought = await buyStock({ profile: profileA, stockId: stock._id.toString(), quantity: 3, requestKey: 'req-buy-1' });
  assert.equal(bought.price, 1000);
  assert.equal(bought.totalCost, 3000);
  assert.equal(bought.balance, beforeBuy - 3000);

  // Duplicate request key must not buy twice.
  await expectAppError(buyStock({ profile: profileA, stockId: stock._id.toString(), quantity: 1, requestKey: 'req-buy-1' }), 'DUPLICATE_REQUEST');
  let holding = await StockHolding.findOne({ userId: profileA.discordId, stockId: stock._id });
  assert.equal(holding?.quantity, 3);

  // Insufficient balance must not change holding or balance.
  const poor = await buyStock({ profile: profileB, stockId: stock._id.toString(), quantity: 1000, requestKey: 'req-buy-poor' }).catch((e) => e);
  // B has 25 Poke from chat; 1000 shares cost 1,000,000 => insufficient.
  assert.ok(poor instanceof AppError && poor.code === 'INSUFFICIENT_BALANCE');

  // Sell 1 share and verify a holding with insufficient quantity is rejected.
  const sold = await sellStock({ profile: profileA, stockId: stock._id.toString(), quantity: 1, requestKey: 'req-sell-1' });
  assert.equal(sold.proceeds, 1000);
  assert.equal(sold.realizedProfit, 0);
  holding = await StockHolding.findOne({ userId: profileA.discordId, stockId: stock._id });
  assert.equal(holding?.quantity, 2);
  await expectAppError(sellStock({ profile: profileA, stockId: stock._id.toString(), quantity: 5, requestKey: 'req-sell-2' }), 'BAD_REQUEST');
  assert.equal((await StockHolding.findOne({ userId: profileA.discordId, stockId: stock._id }))?.quantity, 2);

  // Concurrent buys must never overdraw the balance.
  await adminAdjustBalance({ discordId: profileB.discordId, type: 'grant', amount: 2000, reason: 'concurrency test', ctx });
  const attempts = await Promise.allSettled(
    Array.from({ length: 5 }, (_, i) =>
      buyStock({ profile: profileB, stockId: stock._id.toString(), quantity: 1, requestKey: `concurrent-${i}` }),
    ),
  );
  const successes = attempts.filter((a) => a.status === 'fulfilled');
  const bob = await User.findOne({ discordId: profileB.discordId });
  const bobHolding = await StockHolding.findOne({ userId: profileB.discordId, stockId: stock._id });
  assert.ok(successes.length <= 2, `expected at most 2 successful buys, got ${successes.length}`);
  assert.equal(bobHolding?.quantity ?? 0, successes.length);
  assert.equal(bob!.balance, 2025 - successes.length * 1000);
  assert.ok(bob!.balance >= 0);

  // Price tick updates price within bounds, records history and keeps holdings valid.
  const beforeTick = await Stock.findById(stock._id);
  const tick = await tickStockPrices();
  assert.ok(tick.updated >= 1);
  const afterTick = await Stock.findById(stock._id);
  assert.ok(afterTick);
  assert.equal(afterTick!.previousPrice, beforeTick!.currentPrice);
  assert.ok(afterTick!.currentPrice >= afterTick!.minPrice && afterTick!.currentPrice <= afterTick!.maxPrice);
  const history = await getStockPriceHistory(stock._id.toString(), '24h');
  assert.ok(history.length >= 2, 'initial + tick history expected');
  assert.equal(history[history.length - 1].newPrice, afterTick!.currentPrice);

  // Deterministic price calculation check.
  const upCalc = computeNextPrice({ currentPrice: 1000, priceType: 'up', volatility: 10, minPrice: 1, maxPrice: 100000 }, () => 0.5);
  assert.ok(upCalc.nextPrice > 1000, 'up type should drift upward with roll 0.5');
  const downCalc = computeNextPrice({ currentPrice: 1000, priceType: 'down', volatility: 10, minPrice: 1, maxPrice: 100000 }, () => 0.5);
  assert.ok(downCalc.nextPrice < 1000, 'down type should drift downward with roll 0.5');
  const normalCalc = computeNextPrice({ currentPrice: 1000, priceType: 'normal', volatility: 10, minPrice: 1, maxPrice: 100000 }, () => 0.5);
  assert.equal(normalCalc.nextPrice, 1000);

  // cannot delete a stock held by users, can disable it.
  await expectAppError(deleteStock(stock._id.toString(), ctx), 'CONFLICT');
  await updateStock(stock._id.toString(), { enabled: false }, ctx);
  await expectAppError(buyStock({ profile: profileA, stockId: stock._id.toString(), quantity: 1 }), 'BAD_REQUEST');
  await updateStock(stock._id.toString(), { enabled: true }, ctx);

  // Ranking includes holders.
  const ranking = await getRanking(10);
  assert.equal(ranking[0].discordId, profileA.discordId);
  const holdings = await getUserHoldings(profileA.discordId);
  assert.equal(holdings.length, 1);
});

test('shop: purchase, stock decrement, inventory, oversell and concurrency safety', async () => {
  const item = await createShopItem({ name: '테스트 상품', description: '테스트', price: 300, stock: 2, enabled: true, imageUrl: null }, ctx);
  const before = (await User.findOne({ discordId: profileA.discordId }))!.balance;

  const p1 = await purchaseItem({ profile: profileA, itemId: item._id.toString(), quantity: 1, requestKey: 'shop-1' });
  assert.equal(p1.totalPrice, 300);
  assert.equal(p1.balance, before - 300);
  let updated = await ShopItem.findById(item._id);
  assert.equal(updated?.stock, 1);
  assert.equal(updated?.soldCount, 1);

  await expectAppError(purchaseItem({ profile: profileA, itemId: item._id.toString(), quantity: 1, requestKey: 'shop-1' }), 'DUPLICATE_REQUEST');
  updated = await ShopItem.findById(item._id);
  assert.equal(updated?.stock, 1);

  // Buy the last unit with two concurrent requests: only one may succeed.
  const concurrentShop = await createShopItem({ name: '한정판', description: '', price: 100, stock: 1, enabled: true, imageUrl: null }, ctx);
  await adminAdjustBalance({ discordId: profileB.discordId, type: 'grant', amount: 500, reason: 'shop concurrency', ctx });
  const results = await Promise.allSettled([
    purchaseItem({ profile: profileA, itemId: concurrentShop._id.toString(), quantity: 1, requestKey: 'last-1' }),
    purchaseItem({ profile: profileB, itemId: concurrentShop._id.toString(), quantity: 1, requestKey: 'last-2' }),
  ]);
  const okCount = results.filter((r) => r.status === 'fulfilled').length;
  assert.equal(okCount, 1, 'exactly one purchase of the last unit must succeed');
  const finalLimited = await ShopItem.findById(concurrentShop._id);
  assert.equal(finalLimited?.stock, 0);
  assert.equal(finalLimited?.soldCount, 1);
  await expectAppError(purchaseItem({ profile: profileA, itemId: concurrentShop._id.toString(), quantity: 1, requestKey: 'last-3' }), 'BAD_REQUEST');

  const inventoryA = await getUserInventory(profileA.discordId);
  const boughtItem = inventoryA.find((i) => i.itemName === '테스트 상품');
  assert.ok(boughtItem);
  assert.ok(boughtItem!.quantity >= 1);
  const history = await PurchaseHistory.countDocuments({ itemId: item._id });
  assert.equal(history, 1);

  // Disabled item cannot be purchased.
  await updateShopItem(item._id.toString(), { enabled: false }, ctx);
  await expectAppError(purchaseItem({ profile: profileA, itemId: item._id.toString(), quantity: 1 }), 'BAD_REQUEST');
  await deleteShopItem(item._id.toString(), ctx);
  assert.equal(await ShopItem.findById(item._id), null);
  // Inventory keeps the snapshot after deletion.
  const invAfterDelete = await Inventory.find({ userId: profileA.discordId, itemName: '테스트 상품' });
  assert.ok(invAfterDelete.length >= 1);
});

test('games: default games, rewards, daily limits, duplicate prevention and admin CRUD', async () => {
  const games = await GameModel.find({});
  assert.equal(games.length, 4);

  const bonus = await GameModel.findOne({ key: 'random_bonus' });
  assert.ok(bonus);
  // Deterministic reward: always win, fixed 100 Poke.
  await updateGame(
    bonus!._id.toString(),
    { rewardCondition: 'always', config: { minReward: 100, maxReward: 100 }, rewardAmount: 100, dailyLimit: 1, dailyRewardLimit: 1000 },
    ctx,
  );
  const before = (await User.findOne({ discordId: profileA.discordId }))!.balance;
  const play1 = await playGame({ profile: profileA, gameKey: 'random_bonus', input: {}, requestKey: 'game-req-1' });
  assert.equal(play1.won, true);
  assert.equal(play1.reward, 100);
  assert.equal(play1.balance, before + 100);
  assert.equal(play1.playsToday, 1);

  await expectAppError(playGame({ profile: profileA, gameKey: 'random_bonus', input: {}, requestKey: 'game-req-1' }), 'DUPLICATE_REQUEST');
  const limitErr = await expectAppError(playGame({ profile: profileA, gameKey: 'random_bonus', input: {}, requestKey: 'game-req-2' }), 'GAME_DAILY_LIMIT');
  assert.ok(limitErr);

  const plays = await GameHistory.countDocuments({ userId: profileA.discordId, gameKey: 'random_bonus' });
  assert.equal(plays, 1);
  const logs = await AdminLog.countDocuments({ action: 'game_play', targetId: bonus!._id.toString(), 'after.reward': 100 });
  assert.equal(logs, 1);

  // Number game input validation and reward on match is covered probabilistically via 100% style deterministic check:
  const numberGame = await GameModel.findOne({ key: 'number_guess' });
  await expectAppError(playGame({ profile: profileB, gameKey: 'number_guess', input: { number: 999 } }), 'VALIDATION_ERROR');
  const playNum = await playGame({ profile: profileB, gameKey: 'number_guess', input: { number: 5 } });
  assert.ok(playNum.outcome.winningNumber !== undefined);
  assert.equal(typeof playNum.won, 'boolean');

  // Admin CRUD: create, update, delete a custom game.
  const custom = await createGame(
    { key: 'test_custom', name: '테스트 게임', type: 'lucky_box', rewardAmount: 50, rewardCondition: 'chance', config: { boxCount: 3, winChance: 100 }, dailyLimit: 2, dailyRewardLimit: 100 },
    ctx,
  );
  const playBox = await playGame({ profile: profileB, gameKey: 'test_custom', input: { box: 2 } });
  assert.equal(playBox.won, true);
  assert.equal(playBox.outcome.winningBox, 2);
  await expectAppError(playGame({ profile: profileB, gameKey: 'test_custom', input: { box: 9 } }), 'VALIDATION_ERROR');

  const stats = await getGameStats();
  const customStats = stats.games.find((g) => g.key === 'test_custom');
  assert.equal(customStats?.stats.totalPlays, 1);
  assert.equal(customStats?.stats.wins, 1);
  const historyList = await listGameHistory({ gameId: custom._id.toString(), page: 1, limit: 10 });
  assert.equal(historyList.total, 1);
  await deleteGame(custom._id.toString(), ctx);
  assert.equal(await GameModel.findById(custom._id), null);
});

test('gambling: boost pricing, balance checks, deterministic outcomes, boost clamping and logs', async () => {
  // Pricing rules from the specification.
  assert.equal(computeBoostCost({ pricingType: 'fixed', fixedPrice: 1000, feePercent: 10 }, 999999), 1000);
  assert.equal(computeBoostCost({ pricingType: 'percentage', fixedPrice: 1000, feePercent: 10 }, 10000), 1000);
  assert.equal(computeBoostedProbability(40, { probabilityBonus: 10, maxWinProbability: 80 }), 50);
  assert.equal(computeBoostedProbability(75, { probabilityBonus: 10, maxWinProbability: 80 }), 80);

  await updateGamblingSettings(
    {
      enabled: true,
      winProbability: 0,
      minBet: 100,
      maxBet: 100000,
      winMultiplier: 2,
      lossRatio: 100,
      modes: [
        { key: 'coin', name: '코인 플립', enabled: true, winProbability: null, winMultiplier: null, lossRatio: null },
        { key: 'dice', name: '주사위 홀짝', enabled: true, winProbability: null, winMultiplier: null, lossRatio: null },
        { key: 'roulette', name: '룰렛 색상', enabled: false, winProbability: null, winMultiplier: null, lossRatio: null },
      ],
      boost: {
        enabled: true,
        probabilityBonus: 10,
        maxWinProbability: 80,
        pricingType: 'percentage',
        fixedPrice: 2000,
        feePercent: 10,
        allowedModes: ['coin'],
      },
    },
    ctx,
  );

  // Give user A a known balance.
  const current = (await User.findOne({ discordId: profileA.discordId }))!.balance;
  if (current > 10000) {
    await adminAdjustBalance({ discordId: profileA.discordId, type: 'deduct', amount: current - 10000, reason: 'reset for gamble test', ctx });
  } else if (current < 10000) {
    await adminAdjustBalance({ discordId: profileA.discordId, type: 'grant', amount: 10000 - current, reason: 'reset for gamble test', ctx });
  }
  const startBalance = 10000;

  // Spec example: balance 10,000, bet 9,000, boost fixed 2,000 => total 11,000 => must not run.
  await updateGamblingSettings({ boost: { pricingType: 'fixed', fixedPrice: 2000, allowedModes: ['coin'] } }, ctx);
  const quoteOver = await quoteGamble({ discordId: profileA.discordId, amount: 9000, modeKey: 'coin' });
  assert.equal(quoteOver.boostAvailable, true);
  assert.equal(quoteOver.boostCost, 2000);
  assert.equal(quoteOver.totalWithBoost, 11000);
  assert.equal(quoteOver.canAffordBoost, false);

  const txCountBefore = await TransactionModel.countDocuments({ userId: profileA.discordId });
  const logCountBefore = await AdminLog.countDocuments({ action: 'gamble' });
  await expectAppError(
    executeGamble({ profile: profileA, amount: 9000, modeKey: 'coin', useBoost: true, requestKey: 'gamble-insufficient' }),
    'INSUFFICIENT_BALANCE',
  );
  assert.equal((await User.findOne({ discordId: profileA.discordId }))!.balance, startBalance);
  assert.equal(await TransactionModel.countDocuments({ userId: profileA.discordId }), txCountBefore);
  assert.equal(await AdminLog.countDocuments({ action: 'gamble' }), logCountBefore);

  // Boost on a mode that is not allowed must be rejected.
  await updateGamblingSettings({ boost: { allowedModes: ['coin'] } }, ctx);
  await expectAppError(executeGamble({ profile: profileA, amount: 1000, modeKey: 'dice', useBoost: true }), 'BAD_REQUEST');
  // Disabled mode must be rejected.
  await expectAppError(quoteGamble({ discordId: profileA.discordId, amount: 1000, modeKey: 'roulette' }), 'BAD_REQUEST');
  // Out-of-range bet must be rejected.
  await expectAppError(quoteGamble({ discordId: profileA.discordId, amount: 50, modeKey: 'coin' }), 'VALIDATION_ERROR');
  await expectAppError(quoteGamble({ discordId: profileA.discordId, amount: 500000, modeKey: 'coin' }), 'VALIDATION_ERROR');

  // Deterministic loss: win probability 0%, loss ratio 100%, no boost.
  const loss = await executeGamble({ profile: profileA, amount: 1000, modeKey: 'coin', useBoost: false, requestKey: 'gamble-loss' });
  assert.equal(loss.won, false);
  assert.equal(loss.payout, 0);
  assert.equal(loss.netChange, -1000);
  assert.equal(loss.balance, startBalance - 1000);

  // Deterministic win: 100% win probability, payout multiplier 2.
  await updateGamblingSettings({ winProbability: 100 }, ctx);
  const win = await executeGamble({ profile: profileA, amount: 1000, modeKey: 'coin', useBoost: false, requestKey: 'gamble-win' });
  assert.equal(win.won, true);
  assert.equal(win.payout, 2000);
  assert.equal(win.netChange, 1000);
  assert.equal(win.balance, startBalance);

  // Partial loss ratio: 50% loss returns half the stake. (Use a mode override to force a loss.)
  await updateGamblingSettings(
    { winProbability: 100, lossRatio: 50, modes: [{ key: 'coin', name: '코인 플립', enabled: true, winProbability: 0, winMultiplier: null, lossRatio: null }, { key: 'dice', name: '주사위 홀짝', enabled: true, winProbability: null, winMultiplier: null, lossRatio: null }, { key: 'roulette', name: '룰렛 색상', enabled: false, winProbability: null, winMultiplier: null, lossRatio: null }] },
    ctx,
  );
  const partialLoss = await executeGamble({ profile: profileA, amount: 2000, modeKey: 'coin', useBoost: false, requestKey: 'gamble-partial' });
  assert.equal(partialLoss.won, false);
  assert.equal(partialLoss.stakeLoss, 1000);
  assert.equal(partialLoss.payout, 1000);
  assert.equal(partialLoss.netChange, -1000);
  assert.equal(partialLoss.balance, startBalance - 1000);
  await updateGamblingSettings({ modes: [{ key: 'coin', name: '코인 플립', enabled: true, winProbability: null, winMultiplier: null, lossRatio: null }, { key: 'dice', name: '주사위 홀짝', enabled: true, winProbability: null, winMultiplier: null, lossRatio: null }, { key: 'roulette', name: '룰렛 색상', enabled: false, winProbability: null, winMultiplier: null, lossRatio: null }] }, ctx);

  // Boost with percentage pricing: base 95% + 10%p clamped to 100% => guaranteed win.
  await updateGamblingSettings(
    { winProbability: 95, maxBet: 100000, boost: { enabled: true, probabilityBonus: 10, maxWinProbability: 100, pricingType: 'percentage', fixedPrice: 2000, feePercent: 10, allowedModes: ['coin'] } },
    ctx,
  );
  const balanceNow = (await User.findOne({ discordId: profileA.discordId }))!.balance;
  await adminAdjustBalance({ discordId: profileA.discordId, type: 'grant', amount: 50000 - balanceNow, reason: 'boost test funding', ctx });
  const quoteBoost = await quoteGamble({ discordId: profileA.discordId, amount: 10000, modeKey: 'coin' });
  assert.equal(quoteBoost.baseProbability, 95);
  assert.equal(quoteBoost.boostCost, 1000);
  assert.equal(quoteBoost.boostedProbability, 100);
  assert.equal(quoteBoost.canAffordBoost, true);

  const balanceBeforeBoost = (await User.findOne({ discordId: profileA.discordId }))!.balance;
  const boosted = await executeGamble({ profile: profileA, amount: 10000, modeKey: 'coin', useBoost: true, requestKey: 'gamble-boost' });
  assert.equal(boosted.boostUsed, true);
  assert.equal(boosted.fee, 1000);
  assert.equal(boosted.winProbability, 100);
  assert.equal(boosted.won, true);
  assert.equal(boosted.payout, 20000);
  assert.equal(boosted.netChange, 20000 - 10000 - 1000);
  assert.equal(boosted.balance, balanceBeforeBoost + 9000);

  // Duplicate request key must not execute twice.
  const afterBoostBalance = boosted.balance;
  await expectAppError(executeGamble({ profile: profileA, amount: 10000, modeKey: 'coin', useBoost: true, requestKey: 'gamble-boost' }), 'DUPLICATE_REQUEST');
  assert.equal((await User.findOne({ discordId: profileA.discordId }))!.balance, afterBoostBalance);

  // Logs and transactions record the gamble summary (no dedicated gambling history collection).
  const gambleLogs = await AdminLog.find({ action: 'gamble', 'after.boostUsed': true });
  assert.ok(gambleLogs.length >= 1);
  assert.match(gambleLogs[gambleLogs.length - 1].reason ?? '', /강화권 사용/);
  const gambleTx = await TransactionModel.findOne({ requestKey: 'gamble-boost' });
  assert.equal(gambleTx?.type, 'gamble');
  assert.equal(gambleTx?.amount, 9000);
  assert.equal((gambleTx?.metadata as any).boostUsed, true);

  const collections = (await mongoose.connection.db!.listCollections().toArray()).map((c) => c.name);
  assert.ok(!collections.some((n) => /gamblinghistory|gamblehistory/i.test(n)), 'gambling history collection must not exist');

  // Disabled gambling system rejects quotes.
  await updateGamblingSettings({ enabled: false }, ctx);
  await expectAppError(quoteGamble({ discordId: profileA.discordId, amount: 1000, modeKey: 'coin' }), 'BAD_REQUEST');
  await updateGamblingSettings({ enabled: true }, ctx);
});

test('transfer: moves Poke atomically, records both sides and blocks duplicates, self and insufficient balance', async () => {
  const beforeA = (await User.findOne({ discordId: profileA.discordId }))!.balance;
  const beforeB = (await User.findOne({ discordId: profileB.discordId }))!.balance;
  const result = await transferPoke({ from: profileA, to: profileB, amount: 100, requestKey: 'transfer-test-1' });
  assert.equal(result.amount, 100);
  assert.equal(result.balance, beforeA - 100);
  assert.equal(result.recipientBalance, beforeB + 100);

  await expectAppError(
    transferPoke({ from: profileA, to: profileB, amount: 100, requestKey: 'transfer-test-1' }),
    'DUPLICATE_REQUEST',
  );
  await expectAppError(transferPoke({ from: profileA, to: profileA, amount: 100 }), 'BAD_REQUEST');
  await expectAppError(transferPoke({ from: profileB, to: profileA, amount: 10_000_000_000 }), 'INSUFFICIENT_BALANCE');
  assert.equal((await User.findOne({ discordId: profileA.discordId }))!.balance, beforeA - 100);
  assert.equal((await User.findOne({ discordId: profileB.discordId }))!.balance, beforeB + 100);

  const outTx = await TransactionModel.findOne({ requestKey: 'transfer-test-1:out' });
  const inTx = await TransactionModel.findOne({ requestKey: 'transfer-test-1:in' });
  assert.equal(outTx?.type, 'transfer_out');
  assert.equal(outTx?.amount, -100);
  assert.equal(inTx?.type, 'transfer_in');
  assert.equal(inTx?.amount, 100);
  const sender = await User.findOne({ discordId: profileA.discordId });
  const recipient = await User.findOne({ discordId: profileB.discordId });
  assert.equal(sender!.totalEarned - sender!.totalSpent, sender!.balance);
  assert.equal(recipient!.totalEarned - recipient!.totalSpent, recipient!.balance);
});

test('dashboard, logs and users services return consistent aggregates', async () => {
  const overview = await getDashboardOverview(30);
  const totals = await getGlobalEconomyTotals();
  const sumBalances = (await User.aggregate([{ $group: { _id: null, total: { $sum: '$balance' } } }]))[0]?.total ?? 0;
  assert.equal(overview.summary.circulatingSupply, sumBalances);
  assert.equal(totals.totalUsers, await User.countDocuments({}));
  assert.ok(overview.summary.totalIssued > 0);
  assert.ok(overview.summary.totalStockTrades >= 2);
  assert.ok(overview.summary.totalShopPurchases >= 2);
  assert.equal(overview.dailySeries.length, 30);
  assert.equal(overview.dailySeries[29].circulating, sumBalances);
  assert.ok(overview.recentActivities.length > 0);
  assert.ok(overview.summary.todayIssued > 0);

  // Invariant: totalEarned - totalSpent = balance for every user.
  const users = await User.find({});
  for (const u of users) {
    assert.equal(u.totalEarned - u.totalSpent, u.balance, `ledger invariant broken for ${u.discordId}`);
  }

  const list = await listUsers({ search: 'alice', sort: 'assets' });
  assert.equal(list.total, 1);
  assert.equal(list.items[0].discordId, profileA.discordId);
  const detail = await getUserDetail(profileA.discordId);
  assert.ok(detail.transactions.length > 0);
  assert.ok(detail.holdings.length >= 1);
});

test('backups: create, list, download JSON and delete', async () => {
  const backup = await createBackup({ label: 'manual', createdBy: ctx.sessionId });
  assert.ok(backup.sizeBytes > 0);
  const list = await listBackups();
  assert.ok(list.some((b) => b.id === backup._id.toString()));
  const { json } = await downloadBackup(backup._id.toString());
  const parsed = JSON.parse(json);
  assert.equal(parsed.version, 1);
  assert.ok(Array.isArray(parsed.collections.users));
  assert.ok(parsed.collections.users.length >= 2);
  await deleteBackup(backup._id.toString(), ctx);
  assert.equal(await BackupModel.findById(backup._id), null);
});

test('HTTP API: auth, CSRF, concurrent sessions, settings update and logs search', async () => {
  // 1. Unauthenticated access is blocked.
  for (const [method, path] of [
    ['GET', '/api/dashboard/overview'],
    ['GET', '/api/users'],
    ['GET', '/api/chat-reward'],
    ['GET', '/api/gambling'],
    ['GET', '/api/logs'],
    ['POST', '/api/backups'],
  ] as const) {
    const res = await apiCall(method, path, { body: method === 'POST' ? {} : undefined });
    assert.equal(res.status, 401, `${method} ${path} must require auth`);
  }

  // 2. Two simultaneous logins get independent sessions and HttpOnly cookies.
  const a = await httpLogin();
  const b = await httpLogin();
  assert.notEqual(a.cookie, b.cookie);
  assert.match(a.cookieHeader, /HttpOnly/i);
  assert.match(a.cookieHeader, /SameSite=Lax/i);
  assert.match(a.cookieHeader, /Path=\//i);

  const meA = await apiCall('GET', '/api/auth/me', { cookie: a.cookie });
  const meB = await apiCall('GET', '/api/auth/me', { cookie: b.cookie });
  assert.equal(meA.status, 200);
  assert.equal(meB.status, 200);
  assert.notEqual(meA.json.sessionId, meB.json.sessionId);
  assert.equal(meA.json.csrfToken, a.csrf);

  // 3. Mutating requests without/with wrong CSRF token are blocked.
  const noCsrf = await apiCall('PUT', '/api/chat-reward', { cookie: a.cookie, body: { rewardAmount: 30 } });
  assert.equal(noCsrf.status, 403);
  const badCsrf = await apiCall('PUT', '/api/chat-reward', { cookie: a.cookie, csrf: 'wrong-token', body: { rewardAmount: 30 } });
  assert.equal(badCsrf.status, 403);

  // 4. With session + CSRF, settings changes work and are logged with the session ID.
  const putChat = await apiCall('PUT', '/api/chat-reward', {
    cookie: a.cookie,
    csrf: a.csrf,
    body: { enabled: true, rewardAmount: 30, cooldownSeconds: 30, bonusChance: 5, bonusMin: 1, bonusMax: 10, minMessageLength: 4 },
  });
  assert.equal(putChat.status, 200, putChat.text);
  assert.equal(putChat.json.rewardAmount, 30);
  const persisted = await getChatRewardSettings();
  assert.equal(persisted.rewardAmount, 30);
  assert.equal(persisted.cooldownSeconds, 30);

  const putGambling = await apiCall('PUT', '/api/gambling', {
    cookie: a.cookie,
    csrf: a.csrf,
    body: { enabled: true, winProbability: 42.5, minBet: 200, maxBet: 50000, winMultiplier: 2.1, lossRatio: 90 },
  });
  assert.equal(putGambling.status, 200, putGambling.text);
  assert.equal(putGambling.json.winProbability, 42.5);
  assert.equal((await GamblingSettingsModel.findOne({ key: 'default' }))?.minBet, 200);

  const badGambling = await apiCall('PUT', '/api/gambling', { cookie: a.cookie, csrf: a.csrf, body: { minBet: 0 } });
  assert.equal(badGambling.status, 400);

  const putSystem = await apiCall('PUT', '/api/system-settings', {
    cookie: a.cookie,
    csrf: a.csrf,
    body: { stockUpdateIntervalMinutes: 15, stockPriceChangeEnabled: true, backupEnabled: true, backupIntervalHours: 12 },
  });
  assert.equal(putSystem.status, 200);
  assert.equal(putSystem.json.stockUpdateIntervalMinutes, 15);

  // 5. Stock / shop / game CRUD through the API.
  const stockCreate = await apiCall('POST', '/api/stocks', {
    cookie: a.cookie,
    csrf: a.csrf,
    body: { name: 'API 종목', symbol: 'APIX', currentPrice: 500, priceType: 'normal', volatility: 4, minPrice: 100, maxPrice: 2000 },
  });
  assert.equal(stockCreate.status, 201, stockCreate.text);
  const stockId = stockCreate.json.id;
  const stockDup = await apiCall('POST', '/api/stocks', {
    cookie: a.cookie,
    csrf: a.csrf,
    body: { name: '중복', symbol: 'APIX', currentPrice: 500 },
  });
  assert.equal(stockDup.status, 409);
  const stockUpdate = await apiCall('PUT', `/api/stocks/${stockId}`, { cookie: a.cookie, csrf: a.csrf, body: { volatility: 6, priceType: 'up' } });
  assert.equal(stockUpdate.status, 200, stockUpdate.text);
  assert.equal(stockUpdate.json.volatility, 6);
  const historyRes = await apiCall('GET', `/api/stocks/${stockId}/history?range=24h`, { cookie: a.cookie });
  assert.equal(historyRes.status, 200);
  assert.equal(historyRes.json.items.length, 1);
  const stockDelete = await apiCall('DELETE', `/api/stocks/${stockId}`, { cookie: a.cookie, csrf: a.csrf });
  assert.equal(stockDelete.status, 200);

  const shopCreate = await apiCall('POST', '/api/shop-items', {
    cookie: a.cookie,
    csrf: a.csrf,
    body: { name: 'API 상품', price: 100, stock: 5, unlimited: false, enabled: true },
  });
  assert.equal(shopCreate.status, 201, shopCreate.text);
  const shopUpdate = await apiCall('PUT', `/api/shop-items/${shopCreate.json.id}`, {
    cookie: a.cookie,
    csrf: a.csrf,
    body: { name: 'API 상품 수정', price: 120, unlimited: true },
  });
  assert.equal(shopUpdate.status, 200);
  assert.equal(shopUpdate.json.unlimited, true);
  assert.equal((await apiCall('DELETE', `/api/shop-items/${shopCreate.json.id}`, { cookie: a.cookie, csrf: a.csrf })).status, 200);

  const gamesRes = await apiCall('GET', '/api/games', { cookie: a.cookie });
  assert.equal(gamesRes.status, 200);
  assert.ok(gamesRes.json.games.length >= 4);
  const historyGames = await apiCall('GET', '/api/games/history?page=1&limit=5', { cookie: a.cookie });
  assert.equal(historyGames.status, 200);
  assert.ok(historyGames.json.items.length >= 1);
  const bonusGame = await GameModel.findOne({ key: 'random_bonus' });
  const gameUpdate = await apiCall('PUT', `/api/games/${bonusGame!._id.toString()}`, { cookie: a.cookie, csrf: a.csrf, body: { enabled: false } });
  assert.equal(gameUpdate.status, 200);
  assert.equal(gameUpdate.json.enabled, false);
  await apiCall('PUT', `/api/games/${bonusGame!._id.toString()}`, { cookie: a.cookie, csrf: a.csrf, body: { enabled: true } });

  // 6. Users API: search, detail, grant with reason.
  const usersRes = await apiCall('GET', '/api/users?search=alice&sort=assets', { cookie: a.cookie });
  assert.equal(usersRes.status, 200);
  assert.equal(usersRes.json.total, 1);
  const detailRes = await apiCall('GET', `/api/users/${profileA.discordId}`, { cookie: a.cookie });
  assert.equal(detailRes.status, 200);
  assert.ok(detailRes.json.user.balance > 0);
  const adjustRes = await apiCall('POST', `/api/users/${profileA.discordId}/adjust`, {
    cookie: a.cookie,
    csrf: a.csrf,
    body: { type: 'grant', amount: 123, reason: 'API 테스트 지급' },
  });
  assert.equal(adjustRes.status, 200, adjustRes.text);
  const adjustNoReason = await apiCall('POST', `/api/users/${profileA.discordId}/adjust`, {
    cookie: a.cookie,
    csrf: a.csrf,
    body: { type: 'grant', amount: 10, reason: '' },
  });
  assert.equal(adjustNoReason.status, 400);

  // 7. Logs API: session ID present in admin logs, search and filters work.
  const logsRes = await apiCall('GET', `/api/logs?type=settings_update&search=${encodeURIComponent('도박')}&page=1`, { cookie: a.cookie });
  assert.equal(logsRes.status, 200);
  assert.ok(logsRes.json.items.some((l: any) => l.action === 'settings_update' && l.sessionId === meA.json.sessionId));
  const txLogs = await apiCall('GET', '/api/logs?type=tx:gamble&page=1', { cookie: a.cookie });
  assert.equal(txLogs.status, 200);
  assert.ok(txLogs.json.items.length >= 1);
  assert.ok(txLogs.json.items.every((l: any) => l.action.startsWith('tx:')));
  const typesRes = await apiCall('GET', '/api/logs/types', { cookie: a.cookie });
  assert.equal(typesRes.status, 200);
  assert.ok(typesRes.json.transactionTypes.includes('tx:gamble'));
  const dateFiltered = await apiCall('GET', '/api/logs?from=2099-01-01&to=2099-01-02', { cookie: a.cookie });
  assert.equal(dateFiltered.status, 200);
  assert.equal(dateFiltered.json.items.length, 0);

  // 8. Backup API.
  const backupCreate = await apiCall('POST', '/api/backups', { cookie: a.cookie, csrf: a.csrf, body: {} });
  assert.equal(backupCreate.status, 201, backupCreate.text);
  const backupDownload = await apiCall('GET', `/api/backups/${backupCreate.json.id}/download`, { cookie: a.cookie });
  assert.equal(backupDownload.status, 200);
  assert.equal(JSON.parse(backupDownload.text).version, 1);
  const backupDelete = await apiCall('DELETE', `/api/backups/${backupCreate.json.id}`, { cookie: a.cookie, csrf: a.csrf });
  assert.equal(backupDelete.status, 200);

  // 9. Logout session A only; session B stays valid.
  const logoutA = await apiCall('POST', '/api/auth/logout', { cookie: a.cookie, csrf: a.csrf });
  assert.equal(logoutA.status, 200);
  assert.equal((await apiCall('GET', '/api/auth/me', { cookie: a.cookie })).status, 401);
  assert.equal((await apiCall('GET', '/api/auth/me', { cookie: b.cookie })).status, 200);
  const logoutNoCsrf = await apiCall('POST', '/api/auth/logout', { cookie: b.cookie });
  assert.equal(logoutNoCsrf.status, 403);

  // 10. Unknown API path returns JSON 404.
  const notFound = await apiCall('GET', '/api/does-not-exist', { cookie: b.cookie });
  assert.equal(notFound.status, 404);
  assert.equal(notFound.json.error.code, 'NOT_FOUND');
});

test('HTTP API: static dashboard is served and login failure lockout works', async () => {
  const root = await apiCall('GET', '/');
  assert.equal(root.status, 200);
  assert.match(root.text, /<html/i);
  const dashboard = await apiCall('GET', '/dashboard/');
  assert.equal(dashboard.status, 200);
  assert.match(dashboard.text, /<html/i);

  // Failed login attempts are limited (8 failures then locked).
  for (let i = 0; i < 8; i += 1) {
    const res = await apiCall('POST', '/api/auth/login', { body: { username: 'admin', password: `wrong-${i}` } });
    assert.equal(res.status, 401, `attempt ${i + 1} should be 401, got ${res.status}`);
  }
  const locked = await apiCall('POST', '/api/auth/login', { body: { username: 'admin', password: adminPassword } });
  assert.equal(locked.status, 429);
});

