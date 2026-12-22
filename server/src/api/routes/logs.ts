import { Router } from 'express';
import { AdminLog } from '../../models/AdminLog';
import { TransactionModel } from '../../models/Transaction';
import { User } from '../../models/User';
import { TRANSACTION_TYPES } from '../../config/constants';
import { asyncHandler } from '../http';
import { badRequest } from '../../utils/errors';

export const logsRouter = Router();

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseDate(value: unknown, endOfDay: boolean): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const raw = value.trim();
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  // Date-only values (YYYY-MM-DD) are treated as KST calendar days.
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, day] = raw.split('-').map(Number);
    if (endOfDay) return new Date(Date.UTC(y, m - 1, day + 1, 0, 0, 0) - 9 * 3600 * 1000 - 1);
    return new Date(Date.UTC(y, m - 1, day, 0, 0, 0) - 9 * 3600 * 1000);
  }
  return d;
}

logsRouter.get(
  '/types',
  asyncHandler(async (_req, res) => {
    const adminActions = await AdminLog.distinct('action');
    res.json({
      transactionTypes: TRANSACTION_TYPES.map((t) => `tx:${t}`),
      adminActions: (adminActions as string[]).sort(),
    });
  }),
);

logsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page ?? 1) || 1);
    const limit = Math.min(Math.max(1, Number(req.query.limit ?? 30) || 30), 100);
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const type = typeof req.query.type === 'string' ? req.query.type.trim() : '';
    const from = parseDate(req.query.from, false);
    const to = parseDate(req.query.to, true);
    if ((req.query.from && !from) || (req.query.to && !to)) {
      throw badRequest('날짜 형식이 올바르지 않습니다.');
    }

    const dateFilter: Record<string, Date> = {};
    if (from) dateFilter.$gte = from;
    if (to) dateFilter.$lte = to;

    let includeAdmin = true;
    let includeTx = true;
    let txType: string | null = null;
    let adminAction: string | null = null;
    if (type) {
      if (type.startsWith('tx:')) {
        includeAdmin = false;
        txType = type.slice(3);
      } else {
        includeTx = false;
        adminAction = type;
      }
    }

    const adminFilter: Record<string, unknown> = {};
    if (Object.keys(dateFilter).length > 0) adminFilter.createdAt = dateFilter;
    if (adminAction) adminFilter.action = adminAction;
    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      adminFilter.$or = [
        { action: rx },
        { targetType: rx },
        { targetId: rx },
        { targetLabel: rx },
        { reason: rx },
        { sessionId: rx },
        { actorId: rx },
      ];
    }

    const txFilter: Record<string, unknown> = {};
    if (Object.keys(dateFilter).length > 0) txFilter.createdAt = dateFilter;
    if (txType) txFilter.type = txType;
    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      txFilter.$or = [{ type: rx }, { userId: rx }, { reason: rx }, { requestKey: rx }];
    }

    const FETCH_CAP = 300;
    const [adminRows, adminTotal, txRows, txTotal] = await Promise.all([
      includeAdmin
        ? AdminLog.find(adminFilter).sort({ createdAt: -1 }).limit(FETCH_CAP).lean()
        : Promise.resolve([]),
      includeAdmin ? AdminLog.countDocuments(adminFilter) : Promise.resolve(0),
      includeTx
        ? TransactionModel.find(txFilter).sort({ createdAt: -1 }).limit(FETCH_CAP).lean()
        : Promise.resolve([]),
      includeTx ? TransactionModel.countDocuments(txFilter) : Promise.resolve(0),
    ]);

    const txUserIds = [...new Set(txRows.map((t) => t.userId))];
    const users = txUserIds.length > 0 ? await User.find({ discordId: { $in: txUserIds } }).select('discordId username').lean() : [];
    const userMap = new Map(users.map((u) => [u.discordId, u.username]));

    const merged = [
      ...adminRows.map((l) => ({
        id: String(l._id),
        source: 'admin' as const,
        createdAt: l.createdAt,
        action: l.action as string,
        category: l.category as string,
        actor: l.actor as string,
        actorId: (l.actorId ?? null) as string | null,
        targetType: l.targetType as string,
        targetId: l.targetId as string,
        targetLabel: l.targetLabel as string,
        before: (l.before ?? null) as Record<string, unknown> | null,
        after: (l.after ?? null) as Record<string, unknown> | null,
        reason: (l.reason ?? null) as string | null,
        sessionId: (l.sessionId ?? null) as string | null,
        metadata: undefined as Record<string, unknown> | undefined,
      })),
      ...txRows.map((t) => ({
        id: String(t._id),
        source: 'transaction' as const,
        createdAt: t.createdAt,
        action: `tx:${t.type}`,
        category: 'economy',
        actor: 'discord_user',
        actorId: t.userId,
        targetType: 'user',
        targetId: t.userId,
        targetLabel: userMap.get(t.userId) ?? t.userId,
        before: { balance: t.balanceAfter - t.amount },
        after: { balance: t.balanceAfter, amount: t.amount },
        reason: (t.reason ?? null) as string | null,
        sessionId: null as string | null,
        metadata: t.metadata as Record<string, unknown>,
      })),
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const total = adminTotal + txTotal;
    const items = merged.slice((page - 1) * limit, page * limit);
    res.json({
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      truncated: adminTotal > FETCH_CAP || txTotal > FETCH_CAP,
    });
  }),
);
