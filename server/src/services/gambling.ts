import { withTransaction } from '../database/transaction';
import { User, type IUser } from '../models/User';
import { TransactionModel } from '../models/Transaction';
import {
  GamblingSettingsModel,
  type IGamblingBoost,
  type IGamblingMode,
  type IGamblingSettings,
} from '../models/GamblingSettings';
import { getGamblingSettings } from './settings';
import { ensureUser, assertNotDuplicate, type DiscordProfile } from './ledger';
import { writeAdminLog, type RequestContext } from './logs';
import { AppError, badRequest, insufficientBalance } from '../utils/errors';
import { requireBoolean, requireInt, requireNumber, requireString, requireStringArray, roundTo, formatNumber } from '../utils/number';
import { rollPercent } from '../utils/random';

export interface GamblingSettingsInput {
  enabled?: unknown;
  winProbability?: unknown;
  minBet?: unknown;
  maxBet?: unknown;
  winMultiplier?: unknown;
  lossRatio?: unknown;
  modes?: unknown;
  boost?: unknown;
}

export interface ResolvedMode {
  key: string;
  name: string;
  winProbability: number;
  winMultiplier: number;
  lossRatio: number;
}

export function gamblingSnapshot(settings: IGamblingSettings) {
  return {
    enabled: settings.enabled,
    winProbability: settings.winProbability,
    minBet: settings.minBet,
    maxBet: settings.maxBet,
    winMultiplier: settings.winMultiplier,
    lossRatio: settings.lossRatio,
    modes: settings.modes.map((m) => ({
      key: m.key,
      name: m.name,
      enabled: m.enabled,
      winProbability: m.winProbability,
      winMultiplier: m.winMultiplier,
      lossRatio: m.lossRatio,
    })),
    boost: {
      enabled: settings.boost.enabled,
      probabilityBonus: settings.boost.probabilityBonus,
      maxWinProbability: settings.boost.maxWinProbability,
      pricingType: settings.boost.pricingType,
      fixedPrice: settings.boost.fixedPrice,
      feePercent: settings.boost.feePercent,
      allowedModes: [...settings.boost.allowedModes],
    },
  };
}

function validateModes(value: unknown, existing: IGamblingMode[]): IGamblingMode[] {
  if (!Array.isArray(value)) throw badRequest('도박 방식 목록은 배열이어야 합니다.');
  if (value.length < 1 || value.length > 10) throw badRequest('도박 방식은 1개 이상 10개 이하로 설정하세요.');
  const seen = new Set<string>();
  const modes: IGamblingMode[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') throw badRequest('도박 방식 항목이 올바르지 않습니다.');
    const item = raw as Record<string, unknown>;
    const key = requireString(item.key, '도박 방식 키', { min: 1, max: 20, pattern: /^[a-z0-9_]+$/ });
    if (seen.has(key)) throw badRequest(`도박 방식 키 ${key}이(가) 중복되었습니다.`);
    seen.add(key);
    const prev = existing.find((m) => m.key === key);
    const name = item.name !== undefined ? requireString(item.name, '도박 방식 이름', { min: 1, max: 30 }) : prev?.name ?? key;
    const enabled = item.enabled === undefined ? prev?.enabled ?? true : requireBoolean(item.enabled, '도박 방식 활성화 여부');
    const parseOverride = (v: unknown, label: string, min: number, max: number, allowNull = true): number | null => {
      if (v === null || v === undefined || v === '') return allowNull ? null : (prev?.[label as 'winProbability'] ?? null);
      return roundTo(requireNumber(v, label, min, max), 2);
    };
    modes.push({
      key,
      name,
      enabled,
      winProbability: parseOverride(item.winProbability, '승리 확률', 0, 100),
      winMultiplier: parseOverride(item.winMultiplier, '배당 배율', 0.01, 100),
      lossRatio: parseOverride(item.lossRatio, '손실 비율', 0, 100),
    });
  }
  return modes;
}

function validateBoost(value: unknown, base: IGamblingBoost, modeKeys: string[]): IGamblingBoost {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const pick = <K extends keyof IGamblingBoost>(k: K) => (raw[k] !== undefined ? raw[k] : base[k]);
  const pricingType = pick('pricingType');
  if (pricingType !== 'fixed' && pricingType !== 'percentage') {
    throw badRequest('강화권 가격 계산 방식은 fixed 또는 percentage 중 하나여야 합니다.');
  }
  const allowedModes = requireStringArray(pick('allowedModes') as unknown, '강화권 사용 가능 도박 종류', 10);
  for (const k of allowedModes) {
    if (!modeKeys.includes(k)) throw badRequest(`강화권 사용 도박 종류에 없는 방식(${k})이 포함되었습니다.`);
  }
  return {
    enabled: requireBoolean(pick('enabled'), '강화권 활성화 여부'),
    probabilityBonus: roundTo(requireNumber(pick('probabilityBonus'), '강화권 승리 확률 보정값(%p)', 0, 100), 2),
    maxWinProbability: roundTo(requireNumber(pick('maxWinProbability'), '최대 적용 승리 확률(%)', 1, 100), 2),
    pricingType,
    fixedPrice: requireInt(pick('fixedPrice'), '강화권 고정 가격', 0, 1_000_000_000),
    feePercent: roundTo(requireNumber(pick('feePercent'), '강화권 수수료 비율(%)', 0, 100), 2),
    allowedModes,
  };
}

export async function updateGamblingSettings(input: GamblingSettingsInput, ctx: RequestContext): Promise<IGamblingSettings> {
  return withTransaction(async (session) => {
    const current = await getGamblingSettings();
    const before = gamblingSnapshot(current);
    const doc = await GamblingSettingsModel.findOne({ key: 'default' }).session(session);
    if (!doc) throw new AppError(500, 'SETTINGS_MISSING', '도박 설정을 찾을 수 없습니다.');

    if (input.enabled !== undefined) doc.enabled = requireBoolean(input.enabled, '도박 활성화 여부');
    if (input.winProbability !== undefined) doc.winProbability = roundTo(requireNumber(input.winProbability, '기본 승리 확률(%)', 0, 100), 2);
    if (input.minBet !== undefined) doc.minBet = requireInt(input.minBet, '최소 베팅 금액', 1, 1_000_000_000);
    if (input.maxBet !== undefined) doc.maxBet = requireInt(input.maxBet, '최대 베팅 금액', 1, 1_000_000_000);
    if (doc.maxBet < doc.minBet) throw badRequest('최대 베팅 금액은 최소 베팅 금액보다 크거나 같아야 합니다.');
    if (input.winMultiplier !== undefined) doc.winMultiplier = roundTo(requireNumber(input.winMultiplier, '승리 시 배당 배율', 0.01, 100), 2);
    if (input.lossRatio !== undefined) doc.lossRatio = roundTo(requireNumber(input.lossRatio, '패배 시 손실 비율(%)', 0, 100), 2);
    if (input.modes !== undefined) {
      const modeKeys = new Set((input.modes as Array<{ key?: unknown }>).map((m) => String(m?.key)));
      doc.modes = validateModes(input.modes, doc.modes);
      for (const k of modeKeys) {
        if (!doc.modes.some((m) => m.key === k)) throw badRequest('도박 방식 검증에 실패했습니다.');
      }
    }
    const modeKeys = doc.modes.map((m) => m.key);
    if (doc.boost) {
      const baseBoost = gamblingSnapshot(doc).boost;
      const nextBoost = validateBoost(input.boost, baseBoost, modeKeys);
      doc.set('boost', nextBoost);
    }
    await doc.save({ session });

    await writeAdminLog(
      {
        action: 'settings_update',
        category: 'admin',
        targetType: 'gambling_settings',
        targetId: 'default',
        targetLabel: '도박 설정',
        before,
        after: gamblingSnapshot(doc),
        reason: '도박 설정 변경',
        sessionId: ctx.sessionId,
        ip: ctx.ip,
      },
      session,
    );
    return doc;
  });
}

export function resolveMode(settings: IGamblingSettings, modeKey: string): ResolvedMode {
  const mode = settings.modes.find((m) => m.key === modeKey);
  if (!mode) throw badRequest('존재하지 않는 도박 방식입니다.');
  if (!mode.enabled) throw badRequest('현재 이용할 수 없는 도박 방식입니다.');
  const winProbability = mode.winProbability ?? settings.winProbability;
  const winMultiplier = mode.winMultiplier ?? settings.winMultiplier;
  const lossRatio = mode.lossRatio ?? settings.lossRatio;
  return { key: mode.key, name: mode.name, winProbability, winMultiplier, lossRatio };
}

/** Cost of the boost ticket for a given bet. */
export function computeBoostCost(boost: Pick<IGamblingBoost, 'pricingType' | 'fixedPrice' | 'feePercent'>, betAmount: number): number {
  if (boost.pricingType === 'fixed') return Math.round(boost.fixedPrice);
  return Math.round((betAmount * boost.feePercent) / 100);
}

export function computeBoostedProbability(baseProbability: number, boost: Pick<IGamblingBoost, 'probabilityBonus' | 'maxWinProbability'>): number {
  return roundTo(Math.min(baseProbability + boost.probabilityBonus, boost.maxWinProbability), 4);
}

export interface GambleQuote {
  enabled: boolean;
  amount: number;
  balance: number;
  mode: ResolvedMode;
  baseProbability: number;
  winMultiplier: number;
  lossRatio: number;
  boostAvailable: boolean;
  boostCost: number;
  boostedProbability: number;
  totalWithBoost: number;
  canAffordBase: boolean;
  canAffordBoost: boolean;
  maxWinProbability: number;
  pricingType: 'fixed' | 'percentage';
}

export async function quoteGamble(params: { discordId: string; amount: unknown; modeKey: string }): Promise<GambleQuote> {
  const settings = await getGamblingSettings();
  if (!settings.enabled) throw badRequest('도박 기능이 현재 비활성화되어 있습니다.');
  const amount = requireInt(params.amount, '베팅 금액', settings.minBet, settings.maxBet);
  const mode = resolveMode(settings, params.modeKey);
  const user = await User.findOne({ discordId: params.discordId });
  const balance = user?.balance ?? 0;
  if (balance < amount) throw insufficientBalance(amount, balance);

  const boostAvailable =
    settings.boost.enabled && settings.boost.allowedModes.includes(mode.key);
  const boostCost = boostAvailable ? computeBoostCost(settings.boost, amount) : 0;
  const boostedProbability = computeBoostedProbability(mode.winProbability, settings.boost);
  const totalWithBoost = amount + boostCost;

  return {
    enabled: settings.enabled,
    amount,
    balance,
    mode,
    baseProbability: mode.winProbability,
    winMultiplier: mode.winMultiplier,
    lossRatio: mode.lossRatio,
    boostAvailable,
    boostCost,
    boostedProbability,
    totalWithBoost,
    canAffordBase: balance >= amount,
    canAffordBoost: boostAvailable && balance >= totalWithBoost,
    maxWinProbability: settings.boost.maxWinProbability,
    pricingType: settings.boost.pricingType,
  };
}

export interface GambleResult {
  modeKey: string;
  modeName: string;
  amount: number;
  fee: number;
  boostUsed: boolean;
  winProbability: number;
  baseProbability: number;
  winMultiplier: number;
  lossRatio: number;
  won: boolean;
  payout: number;
  stakeLoss: number;
  netChange: number;
  balanceBefore: number;
  balance: number;
  transactionId: string;
}

/**
 * Executes a gamble atomically: balance check, deduction, result and payout happen in one transaction.
 * The result is decided on the server with a cryptographically secure RNG.
 */
export async function executeGamble(params: {
  profile: DiscordProfile;
  amount: unknown;
  modeKey: string;
  useBoost: boolean;
  requestKey?: string | null;
}): Promise<GambleResult> {
  const { profile } = params;
  await ensureUser(profile);

  return withTransaction(async (session) => {
    await assertNotDuplicate(params.requestKey, session);
    const settings = await GamblingSettingsModel.findOne({ key: 'default' }).session(session);
    if (!settings) throw badRequest('도박 설정을 찾을 수 없습니다.');
    if (!settings.enabled) throw badRequest('도박 기능이 현재 비활성화되어 있습니다.');

    const amount = requireInt(params.amount, '베팅 금액', settings.minBet, settings.maxBet);
    const mode = resolveMode(settings, params.modeKey);
    const useBoost = Boolean(params.useBoost);

    let fee = 0;
    let probability = mode.winProbability;
    if (useBoost) {
      if (!settings.boost.enabled) throw badRequest('강화권 기능이 비활성화되어 있습니다.');
      if (!settings.boost.allowedModes.includes(mode.key)) throw badRequest('이 도박 방식에는 강화권을 사용할 수 없습니다.');
      fee = computeBoostCost(settings.boost, amount);
      probability = computeBoostedProbability(mode.winProbability, settings.boost);
    }

    const totalCost = amount + fee;
    const now = new Date();
    const before = await User.findOne({ discordId: profile.discordId }).session(session);
    if (!before) throw new AppError(404, 'USER_NOT_FOUND', '이용자를 찾을 수 없습니다.');
    const balanceBefore = before.balance;
    if (balanceBefore < totalCost) {
      throw insufficientBalance(totalCost, balanceBefore);
    }

    // Atomic conditional deduction of stake + boost fee.
    const afterDeduct = await User.findOneAndUpdate(
      { discordId: profile.discordId, balance: { $gte: totalCost } },
      {
        $inc: { balance: -totalCost, totalSpent: totalCost },
        $set: { lastActivityAt: now, username: profile.username, displayName: profile.displayName ?? null, avatar: profile.avatar ?? null },
      },
      { new: true, session },
    );
    if (!afterDeduct) {
      throw insufficientBalance(totalCost, balanceBefore);
    }

    // Cryptographically secure roll, server side only.
    const won = rollPercent(probability);

    let payout = 0;
    let stakeLoss = 0;
    if (won) {
      payout = Math.round(amount * mode.winMultiplier);
    } else {
      stakeLoss = Math.round((amount * mode.lossRatio) / 100);
      payout = amount - stakeLoss; // partial refund when lossRatio < 100
    }

    let finalUser: IUser = afterDeduct;
    if (payout > 0) {
      const updated = await User.findOneAndUpdate(
        { discordId: profile.discordId },
        { $inc: { balance: payout, totalEarned: payout } },
        { new: true, session },
      );
      if (!updated) throw new AppError(500, 'BALANCE_UPDATE_FAILED', '잔액 정산에 실패했습니다.');
      finalUser = updated;
    }

    const netChange = payout - totalCost;
    const [transaction] = await TransactionModel.create(
      [
        {
          userId: profile.discordId,
          type: 'gamble',
          amount: netChange,
          balanceAfter: finalUser.balance,
          reason: `도박: ${mode.name}${useBoost ? ` (강화권 사용, 비용 ${fee})` : ''} ${won ? '승리' : '패배'}`,
          metadata: {
            modeKey: mode.key,
            modeName: mode.name,
            stake: amount,
            fee,
            boostUsed: useBoost,
            winProbability: probability,
            winMultiplier: mode.winMultiplier,
            lossRatio: mode.lossRatio,
            won,
            payout,
            stakeLoss,
          },
          requestKey: params.requestKey ?? null,
          createdAt: now,
        },
      ],
      { session },
    );

    const summary =
      `도박 실행: ${mode.name} | 베팅 ${formatNumber(amount)} Poke | ` +
      (useBoost
        ? `강화권 사용 (비용 ${formatNumber(fee)} Poke, 승리 확률 ${mode.winProbability}% → ${probability}%) | `
        : '강화권 미사용 | ') +
      `${won ? '승리' : '패배'} | 정산 ${netChange >= 0 ? '+' : ''}${formatNumber(netChange)} Poke ` +
      `(지급 ${formatNumber(payout)} Poke, 잔액 ${formatNumber(balanceBefore)} → ${formatNumber(finalUser.balance)})`;

    await writeAdminLog(
      {
        action: 'gamble',
        category: 'economy',
        actor: 'discord_user',
        actorId: profile.discordId,
        targetType: 'user',
        targetId: profile.discordId,
        targetLabel: profile.username,
        before: { balance: balanceBefore },
        after: {
          balance: finalUser.balance,
          mode: mode.name,
          modeKey: mode.key,
          stake: amount,
          boostUsed: useBoost,
          boostFee: fee,
          winProbability: probability,
          won,
          payout,
          stakeLoss,
          netChange,
        },
        reason: summary,
      },
      session,
    );

    return {
      modeKey: mode.key,
      modeName: mode.name,
      amount,
      fee,
      boostUsed: useBoost,
      winProbability: probability,
      baseProbability: mode.winProbability,
      winMultiplier: mode.winMultiplier,
      lossRatio: mode.lossRatio,
      won,
      payout,
      stakeLoss,
      netChange,
      balanceBefore,
      balance: finalUser.balance,
      transactionId: transaction._id.toString(),
    };
  });
}
