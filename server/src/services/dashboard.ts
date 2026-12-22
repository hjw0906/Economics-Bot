import { User } from '../models/User';
import { TransactionModel } from '../models/Transaction';
import { PurchaseHistory } from '../models/PurchaseHistory';
import { GameHistory } from '../models/GameHistory';
import { todayStartKst } from '../utils/number';
import { getGlobalEconomyTotals } from './users';

function kstDateKey(date: Date): string {
  const kst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return kst.toISOString().slice(0, 10);
}

export async function getDashboardOverview(days = 30) {
  const safeDays = Math.min(Math.max(7, Math.trunc(days)), 90);
  const todayStart = todayStartKst();
  const now = new Date();
  // Start of the chart window in KST.
  const windowStartUtc = new Date(todayStart.getTime() - (safeDays - 1) * 86400000);

  const [totals, todayAgg, totalStockTrades, totalShopPurchases, totalGamePlays, dailyAgg, recent] = await Promise.all([
    getGlobalEconomyTotals(),
    TransactionModel.aggregate([
      { $match: { createdAt: { $gte: todayStart } } },
      {
        $group: {
          _id: null,
          issued: { $sum: { $cond: [{ $gt: ['$amount', 0] }, '$amount', 0] } },
          spent: { $sum: { $cond: [{ $lt: ['$amount', 0] }, { $abs: '$amount' }, 0] } },
        },
      },
    ]),
    TransactionModel.countDocuments({ type: { $in: ['stock_buy', 'stock_sell'] } }),
    PurchaseHistory.countDocuments({}),
    GameHistory.countDocuments({}),
    TransactionModel.aggregate([
      { $match: { createdAt: { $gte: windowStartUtc } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: '+09:00' } },
          issued: { $sum: { $cond: [{ $gt: ['$amount', 0] }, '$amount', 0] } },
          spent: { $sum: { $cond: [{ $lt: ['$amount', 0] }, { $abs: '$amount' }, 0] } },
          net: { $sum: '$amount' },
          count: { $sum: 1 },
        },
      },
    ]),
    TransactionModel.aggregate([
      { $sort: { createdAt: -1 } },
      { $limit: 12 },
      {
        $lookup: {
          from: 'users',
          localField: 'userId',
          foreignField: 'discordId',
          as: 'user',
        },
      },
      { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
      { $project: { _id: 0, id: { $toString: '$_id' }, userId: 1, type: 1, amount: 1, balanceAfter: 1, reason: 1, metadata: 1, createdAt: 1, username: { $ifNull: ['$user.username', '알 수 없음'] } } },
    ]),
  ]);

  const todayIssued = (todayAgg[0]?.issued as number) ?? 0;
  const todaySpent = (todayAgg[0]?.spent as number) ?? 0;

  const dayMap = new Map<string, { issued: number; spent: number; net: number; count: number }>();
  for (const row of dailyAgg) {
    dayMap.set(row._id as string, { issued: row.issued, spent: row.spent, net: row.net, count: row.count });
  }
  const keys: string[] = [];
  for (let i = safeDays - 1; i >= 0; i -= 1) {
    keys.push(kstDateKey(new Date(now.getTime() - i * 86400000)));
  }
  // Circulating supply at end of each day = current supply - net change after that day.
  const circulatingByDay = new Map<string, number>();
  let netAfter = 0;
  for (let i = keys.length - 1; i >= 0; i -= 1) {
    const key = keys[i];
    circulatingByDay.set(key, Math.max(0, Math.round(totals.circulatingSupply - netAfter)));
    netAfter += dayMap.get(key)?.net ?? 0;
  }
  const dailySeries = keys.map((date) => {
    const d = dayMap.get(date);
    return {
      date,
      issued: d?.issued ?? 0,
      spent: d?.spent ?? 0,
      net: d?.net ?? 0,
      activityCount: d?.count ?? 0,
      circulating: circulatingByDay.get(date) ?? 0,
    };
  });

  return {
    summary: {
      totalUsers: totals.totalUsers,
      totalIssued: totals.totalIssued,
      circulatingSupply: totals.circulatingSupply,
      todayIssued,
      todaySpent,
      totalStockTrades,
      totalShopPurchases,
      totalGamePlays,
      totalAdminLogsPending: 0,
    },
    dailySeries,
    recentActivities: recent,
    generatedAt: new Date(),
  };
}
