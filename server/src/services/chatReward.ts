import { withTransaction } from '../database/transaction';
import { ChatRewardSettingsModel, type IChatRewardSettings } from '../models/ChatRewardSettings';
import { User } from '../models/User';
import { TransactionModel } from '../models/Transaction';
import { getChatRewardSettings } from './settings';
import { ensureUser, type DiscordProfile } from './ledger';
import { writeAdminLog, type RequestContext } from './logs';
import { badRequest, validationError } from '../utils/errors';
import { requireBoolean, requireInt, requireNumber, requireStringArray } from '../utils/number';
import { rollPercent, secureRandomInt } from '../utils/random';

export interface ChatRewardSettingsInput {
  enabled?: unknown;
  rewardAmount?: unknown;
  cooldownSeconds?: unknown;
  bonusChance?: unknown;
  bonusMin?: unknown;
  bonusMax?: unknown;
  minMessageLength?: unknown;
  excludedChannelIds?: unknown;
  excludedRoleIds?: unknown;
}

export function chatRewardSnapshot(s: IChatRewardSettings) {
  return {
    enabled: s.enabled,
    rewardAmount: s.rewardAmount,
    cooldownSeconds: s.cooldownSeconds,
    bonusChance: s.bonusChance,
    bonusMin: s.bonusMin,
    bonusMax: s.bonusMax,
    minMessageLength: s.minMessageLength,
    excludedChannelIds: [...s.excludedChannelIds],
    excludedRoleIds: [...s.excludedRoleIds],
  };
}

export async function updateChatRewardSettings(input: ChatRewardSettingsInput, ctx: RequestContext): Promise<IChatRewardSettings> {
  return withTransaction(async (session) => {
    const current = await getChatRewardSettings();
    const before = chatRewardSnapshot(current);
    const doc = await ChatRewardSettingsModel.findOne({ key: 'default' }).session(session);
    if (!doc) throw badRequest('채팅 보상 설정을 찾을 수 없습니다.');

    if (input.enabled !== undefined) doc.enabled = requireBoolean(input.enabled, '채팅 보상 활성화 여부');
    if (input.rewardAmount !== undefined) doc.rewardAmount = requireInt(input.rewardAmount, '채팅 1회당 지급 Poke', 0, 1_000_000_000);
    if (input.cooldownSeconds !== undefined) doc.cooldownSeconds = requireInt(input.cooldownSeconds, '보상 지급 쿨다운(초)', 0, 86400);
    if (input.bonusChance !== undefined) doc.bonusChance = requireNumber(input.bonusChance, '추가 보상 확률(%)', 0, 100);
    if (input.bonusMin !== undefined) doc.bonusMin = requireInt(input.bonusMin, '추가 보상 최소 금액', 0, 1_000_000_000);
    if (input.bonusMax !== undefined) doc.bonusMax = requireInt(input.bonusMax, '추가 보상 최대 금액', 0, 1_000_000_000);
    if (doc.bonusMax < doc.bonusMin) throw validationError('추가 보상 최대 금액은 최소 금액보다 크거나 같아야 합니다.');
    if (doc.rewardAmount === 0 && doc.bonusMax === 0) throw validationError('기본 보상 또는 추가 보상 중 하나는 0보다 커야 합니다.');
    if (input.minMessageLength !== undefined) doc.minMessageLength = requireInt(input.minMessageLength, '최소 메시지 길이', 0, 2000);
    if (input.excludedChannelIds !== undefined) doc.excludedChannelIds = requireStringArray(input.excludedChannelIds, '보상 제외 채널');
    if (input.excludedRoleIds !== undefined) doc.excludedRoleIds = requireStringArray(input.excludedRoleIds, '보상 제외 역할');
    await doc.save({ session });

    await writeAdminLog(
      {
        action: 'settings_update',
        category: 'admin',
        targetType: 'chat_reward_settings',
        targetId: 'default',
        targetLabel: '채팅 보상 설정',
        before,
        after: chatRewardSnapshot(doc),
        reason: '채팅 보상 설정 변경',
        sessionId: ctx.sessionId,
        ip: ctx.ip,
      },
      session,
    );
    return doc;
  });
}

// ---------- Anti-spam duplicate detection (in-memory cache, not economic data) ----------
const recentMessages = new Map<string, { hashes: string[]; at: number }>();
const DUPLICATE_WINDOW_MS = 10 * 60 * 1000;
const MAX_CACHE_SIZE = 5000;
const MAX_HASHES_PER_USER = 5;

function normalizeForSpam(content: string): string {
  return content
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/(.)\1+/g, '$1')
    .trim();
}

function isDuplicateSpam(discordId: string, content: string, nowMs: number): boolean {
  const hash = normalizeForSpam(content);
  const prev = recentMessages.get(discordId);
  if (prev && nowMs - prev.at < DUPLICATE_WINDOW_MS) {
    if (prev.hashes.includes(hash)) return true;
    prev.hashes.push(hash);
    if (prev.hashes.length > MAX_HASHES_PER_USER) prev.hashes.shift();
    prev.at = nowMs;
    return false;
  }
  recentMessages.set(discordId, { hashes: [hash], at: nowMs });
  if (recentMessages.size > MAX_CACHE_SIZE) {
    for (const [key, value] of recentMessages) {
      if (nowMs - value.at > DUPLICATE_WINDOW_MS) recentMessages.delete(key);
      if (recentMessages.size <= MAX_CACHE_SIZE / 2) break;
    }
  }
  return false;
}

export function clearSpamCache(): void {
  recentMessages.clear();
}

export interface ChatMessageInput {
  messageId: string;
  profile: DiscordProfile;
  channelId: string;
  parentChannelId?: string | null;
  roleIds: string[];
  content: string;
}

export interface ChatRewardOutcome {
  rewarded: boolean;
  reason: string;
  base: number;
  bonus: number;
  total: number;
  balance: number | null;
}

/**
 * Processes a Discord message and awards Poke when all conditions pass.
 * Settings are read fresh from the database so dashboard changes apply immediately.
 */
export async function processChatMessage(input: ChatMessageInput): Promise<ChatRewardOutcome> {
  const empty = (reason: string): ChatRewardOutcome => ({ rewarded: false, reason, base: 0, bonus: 0, total: 0, balance: null });

  const settings = await getChatRewardSettings();
  if (!settings.enabled) return empty('disabled');
  if (settings.excludedChannelIds.includes(input.channelId)) return empty('excluded_channel');
  if (input.parentChannelId && settings.excludedChannelIds.includes(input.parentChannelId)) return empty('excluded_channel');
  if (input.roleIds.some((r) => settings.excludedRoleIds.includes(r))) return empty('excluded_role');

  const trimmed = input.content.trim();
  if (trimmed.length < settings.minMessageLength) return empty('too_short');

  const now = new Date();
  if (isDuplicateSpam(input.profile.discordId, trimmed, now.getTime())) return empty('duplicate_message');

  // Pre-check the cooldown using the current balance snapshot (real guard is atomic below).
  const existing = await User.findOne({ discordId: input.profile.discordId });
  if (existing?.lastChatRewardAt) {
    const elapsed = now.getTime() - existing.lastChatRewardAt.getTime();
    if (elapsed < settings.cooldownSeconds * 1000) return empty('cooldown');
  }

  const base = settings.rewardAmount;
  let bonus = 0;
  if (settings.bonusChance > 0 && settings.bonusMax > 0 && rollPercent(settings.bonusChance)) {
    const min = Math.min(settings.bonusMin, settings.bonusMax);
    const max = Math.max(settings.bonusMin, settings.bonusMax);
    bonus = min === max ? min : secureRandomInt(min, max);
  }
  const total = base + bonus;
  if (total <= 0) return empty('zero_reward');

  await ensureUser(input.profile);

  const baseKey = `${input.messageId}:base`;
  const bonusKey = `${input.messageId}:bonus`;

  const result = await withTransaction(async (session) => {
    // Check duplicate message processing by unique request keys.
    const dupKeys = [base > 0 ? baseKey : null, bonus > 0 ? bonusKey : null].filter(Boolean) as string[];
    if (dupKeys.length > 0) {
      const dup = await TransactionModel.exists({ requestKey: { $in: dupKeys } }).session(session);
      if (dup) return null;
    }

    const cutoff = new Date(now.getTime() - settings.cooldownSeconds * 1000);
    // Atomic cooldown guard: only one concurrent message can claim the reward slot.
    const user = await User.findOneAndUpdate(
      {
        discordId: input.profile.discordId,
        $or: [{ lastChatRewardAt: null }, { lastChatRewardAt: { $lte: cutoff } }],
      },
      {
        $inc: { balance: total, totalEarned: total },
        $set: {
          lastChatRewardAt: now,
          lastActivityAt: now,
          username: input.profile.username,
          displayName: input.profile.displayName ?? null,
          avatar: input.profile.avatar ?? null,
        },
      },
      { new: true, session },
    );
    if (!user) return null;

    const rows = [];
    if (base > 0) {
      rows.push({
        userId: input.profile.discordId,
        type: 'chat_reward',
        amount: base,
        balanceAfter: user.balance - bonus,
        reason: '채팅 보상',
        metadata: { channelId: input.channelId, messageId: input.messageId },
        requestKey: baseKey,
        createdAt: now,
      });
    }
    if (bonus > 0) {
      rows.push({
        userId: input.profile.discordId,
        type: 'chat_bonus',
        amount: bonus,
        balanceAfter: user.balance,
        reason: '채팅 추가 보상',
        metadata: { channelId: input.channelId, messageId: input.messageId, base },
        requestKey: bonusKey,
        createdAt: now,
      });
    }
    if (rows.length > 0) await TransactionModel.create(rows, { session, ordered: true });
    return { balance: user.balance };
  });

  if (!result) return empty('cooldown_or_duplicate');
  return { rewarded: true, reason: 'rewarded', base, bonus, total, balance: result.balance };
}
