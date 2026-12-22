import { Types } from 'mongoose';
import { withTransaction } from '../database/transaction';
import { GameModel, type IGame, type IGameConfig } from '../models/Game';
import { GameHistory } from '../models/GameHistory';
import { User } from '../models/User';
import { ensureUser, creditUser, type DiscordProfile } from './ledger';
import { writeAdminLog, type RequestContext } from './logs';
import { AppError, badRequest, conflict, notFound, validationError } from '../utils/errors';
import { requireBoolean, requireInt, requireNumber, requireString, todayStartKst } from '../utils/number';
import { rollPercent, secureRandomInt } from '../utils/random';
import { GAME_TYPES, type GameType } from '../config/constants';

export interface GameInput {
  key?: unknown;
  name?: unknown;
  description?: unknown;
  type?: unknown;
  enabled?: unknown;
  rewardAmount?: unknown;
  rewardCondition?: unknown;
  config?: Record<string, unknown>;
  dailyLimit?: unknown;
  dailyRewardLimit?: unknown;
}

const KEY_PATTERN = /^[a-z0-9_]{2,40}$/;

export function gameSnapshot(game: IGame) {
  return {
    id: game._id.toString(),
    key: game.key,
    name: game.name,
    description: game.description,
    type: game.type,
    enabled: game.enabled,
    rewardAmount: game.rewardAmount,
    rewardCondition: game.rewardCondition,
    config: game.config,
    dailyLimit: game.dailyLimit,
    dailyRewardLimit: game.dailyRewardLimit,
    createdAt: game.createdAt,
  };
}

export async function ensureDefaultGames(): Promise<void> {
  const count = await GameModel.countDocuments();
  if (count > 0) return;
  await GameModel.create([
    {
      key: 'number_guess',
      name: '숫자 맞히기',
      description: '1부터 10까지 숫자 중 하나를 골라요. 서버가 고른 숫자와 같으면 보상을 받아요.',
      type: 'number_guess',
      enabled: true,
      rewardAmount: 300,
      rewardCondition: 'exact_match',
      config: { numberMin: 1, numberMax: 10 },
      dailyLimit: 5,
      dailyRewardLimit: 3000,
    },
    {
      key: 'lucky_box',
      name: '랜덤 상자 열기',
      description: '3개의 상자 중 하나를 골라요. 당첨 상자를 열면 보상을 받아요.',
      type: 'lucky_box',
      enabled: true,
      rewardAmount: 200,
      rewardCondition: 'chance',
      config: { boxCount: 3, winChance: 35 },
      dailyLimit: 10,
      dailyRewardLimit: 2000,
    },
    {
      key: 'lucky_number',
      name: '행운의 번호',
      description: '1부터 20까지 행운의 번호를 골라요. 서버가 뽑은 번호와 같으면 보상을 받아요.',
      type: 'lucky_number',
      enabled: true,
      rewardAmount: 500,
      rewardCondition: 'exact_match',
      config: { numberMin: 1, numberMax: 20 },
      dailyLimit: 5,
      dailyRewardLimit: 5000,
    },
    {
      key: 'random_bonus',
      name: '랜덤 보너스',
      description: '운이 좋으면 랜덤한 Poke 보너스를 받아요.',
      type: 'random_bonus',
      enabled: true,
      rewardAmount: 100,
      rewardCondition: 'chance',
      config: { winChance: 60, minReward: 50, maxReward: 300 },
      dailyLimit: 5,
      dailyRewardLimit: 3000,
    },
  ]);
}

function parseGameType(value: unknown, fallback?: GameType): GameType {
  if (value === undefined && fallback) return fallback;
  if (typeof value !== 'string' || !GAME_TYPES.includes(value as GameType)) {
    throw validationError('게임 유형이 올바르지 않습니다.');
  }
  return value as GameType;
}

function validateConfig(type: GameType, raw: Record<string, unknown> | undefined, condition: string): IGameConfig {
  const cfg = raw ?? {};
  if (type === 'number_guess' || type === 'lucky_number') {
    const numberMin = requireInt(cfg.numberMin ?? 1, '숫자 최솟값', 1, 10000);
    const numberMax = requireInt(cfg.numberMax ?? 10, '숫자 최댓값', 1, 100000);
    if (numberMin >= numberMax) throw validationError('숫자 최댓값은 최솟값보다 커야 합니다.');
    return { numberMin, numberMax };
  }
  if (type === 'lucky_box') {
    const boxCount = requireInt(cfg.boxCount ?? 3, '상자 개수', 2, 5);
    const winChance = condition === 'always' ? 100 : requireNumber(cfg.winChance ?? 35, '당첨 확률(%)', 0, 100);
    return { boxCount, winChance };
  }
  // random_bonus
  const winChance = condition === 'always' ? 100 : requireNumber(cfg.winChance ?? 100, '당첨 확률(%)', 0, 100);
  const minReward = requireInt(cfg.minReward ?? 50, '최소 보상', 0, 1_000_000_000);
  const maxReward = requireInt(cfg.maxReward ?? 300, '최대 보상', 0, 1_000_000_000);
  if (minReward > maxReward) throw validationError('최대 보상은 최소 보상보다 크거나 같아야 합니다.');
  return { winChance, minReward, maxReward };
}

function normalizeCondition(type: GameType, value: unknown): 'exact_match' | 'chance' | 'always' {
  if (type === 'number_guess' || type === 'lucky_number') {
    if (value !== undefined && value !== 'exact_match') {
      throw validationError('숫자 맞히기 게임의 보상 조건은 정답 일치(exact_match)만 가능합니다.');
    }
    return 'exact_match';
  }
  if (value === undefined) return 'chance';
  if (value !== 'chance' && value !== 'always') {
    throw validationError('보상 지급 조건은 chance 또는 always 중 하나여야 합니다.');
  }
  return value;
}

export async function listGames(options: { includeDisabled?: boolean } = {}): Promise<IGame[]> {
  const filter = options.includeDisabled ? {} : { enabled: true };
  return GameModel.find(filter).sort({ createdAt: 1 });
}

export async function createGame(input: GameInput, ctx: RequestContext): Promise<IGame> {
  const key = requireString(input.key, '게임 키', { min: 2, max: 40 }).toLowerCase();
  if (!KEY_PATTERN.test(key)) throw validationError('게임 키는 영문 소문자, 숫자, 밑줄(_) 2~40자로 입력하세요.');
  if (await GameModel.exists({ key })) throw conflict(`게임 키 ${key}이(가) 이미 존재합니다.`);
  const name = requireString(input.name, '게임 이름', { min: 1, max: 60 });
  const description = requireString(input.description, '게임 설명', { optional: true, max: 500 });
  const type = parseGameType(input.type);
  const condition = normalizeCondition(type, input.rewardCondition);
  const config = validateConfig(type, input.config, condition);
  const rewardAmount = requireInt(input.rewardAmount, '보상 금액', 0, 1_000_000_000);
  const dailyLimit = requireInt(input.dailyLimit ?? 5, '일일 참여 횟수', 0, 1000);
  const dailyRewardLimit = requireInt(input.dailyRewardLimit ?? 5000, '일일 보상 한도', 0, 1_000_000_000_000);
  const enabled = input.enabled === undefined ? true : requireBoolean(input.enabled, '게임 활성화 여부');

  return withTransaction(async (session) => {
    const [created] = await GameModel.create(
      [{ key, name, description, type, enabled, rewardAmount, rewardCondition: condition, config, dailyLimit, dailyRewardLimit }],
      { session },
    );
    await writeAdminLog(
      {
        action: 'game_create',
        category: 'admin',
        targetType: 'game',
        targetId: created._id.toString(),
        targetLabel: created.name,
        before: null,
        after: gameSnapshot(created),
        reason: '게임 추가',
        sessionId: ctx.sessionId,
        ip: ctx.ip,
      },
      session,
    );
    return created;
  });
}

export async function updateGame(id: string, input: GameInput, ctx: RequestContext): Promise<IGame> {
  if (!Types.ObjectId.isValid(id)) throw badRequest('잘못된 게임 ID입니다.');
  return withTransaction(async (session) => {
    const game = await GameModel.findById(id).session(session);
    if (!game) throw notFound('게임을 찾을 수 없습니다.');
    const before = gameSnapshot(game);

    if (input.name !== undefined) game.name = requireString(input.name, '게임 이름', { min: 1, max: 60 });
    if (input.description !== undefined) game.description = requireString(input.description, '게임 설명', { optional: true, max: 500 });
    const type = input.type !== undefined ? parseGameType(input.type) : (game.type as GameType);
    if (input.type !== undefined && input.type !== game.type) {
      const historyExists = await GameHistory.exists({ gameId: game._id }).session(session);
      if (historyExists) throw conflict('참여 기록이 있는 게임은 유형을 변경할 수 없습니다.');
      game.type = type;
    }
    const condition = normalizeCondition(type, input.rewardCondition !== undefined ? input.rewardCondition : game.rewardCondition);
    const rawConfig = input.config !== undefined ? input.config : (game.config as Record<string, unknown>);
    game.config = validateConfig(type, rawConfig, condition);
    game.rewardCondition = condition;
    if (input.rewardAmount !== undefined) game.rewardAmount = requireInt(input.rewardAmount, '보상 금액', 0, 1_000_000_000);
    if (input.dailyLimit !== undefined) game.dailyLimit = requireInt(input.dailyLimit, '일일 참여 횟수', 0, 1000);
    if (input.dailyRewardLimit !== undefined) game.dailyRewardLimit = requireInt(input.dailyRewardLimit, '일일 보상 한도', 0, 1_000_000_000_000);
    if (input.enabled !== undefined) game.enabled = requireBoolean(input.enabled, '게임 활성화 여부');
    await game.save({ session });

    await writeAdminLog(
      {
        action: 'game_update',
        category: 'admin',
        targetType: 'game',
        targetId: game._id.toString(),
        targetLabel: game.name,
        before,
        after: gameSnapshot(game),
        reason: '게임 수정',
        sessionId: ctx.sessionId,
        ip: ctx.ip,
      },
      session,
    );
    return game;
  });
}

export async function deleteGame(id: string, ctx: RequestContext): Promise<void> {
  if (!Types.ObjectId.isValid(id)) throw badRequest('잘못된 게임 ID입니다.');
  await withTransaction(async (session) => {
    const game = await GameModel.findById(id).session(session);
    if (!game) throw notFound('게임을 찾을 수 없습니다.');
    const before = gameSnapshot(game);
    await GameModel.deleteOne({ _id: game._id }).session(session);
    await writeAdminLog(
      {
        action: 'game_delete',
        category: 'admin',
        targetType: 'game',
        targetId: game._id.toString(),
        targetLabel: game.name,
        before,
        after: null,
        reason: '게임 삭제',
        sessionId: ctx.sessionId,
        ip: ctx.ip,
      },
      session,
    );
  });
}

export interface PlayInput {
  number?: unknown;
  box?: unknown;
}

export async function playGame(params: {
  profile: DiscordProfile;
  gameKey: string;
  input: PlayInput;
  requestKey?: string | null;
}) {
  const { profile, gameKey, input } = params;
  return withTransaction(async (session) => {
    if (params.requestKey) {
      const dup = await GameHistory.exists({ requestKey: params.requestKey }).session(session);
      if (dup) throw new AppError(409, 'DUPLICATE_REQUEST', '이미 처리된 요청입니다.');
    }
    const game = await GameModel.findOne({ key: gameKey }).session(session);
    if (!game) throw notFound('게임을 찾을 수 없습니다.');
    if (!game.enabled) throw badRequest('현재 이용할 수 없는 게임입니다.');

    const today = todayStartKst();
    const playsToday = await GameHistory.countDocuments({
      userId: profile.discordId,
      gameId: game._id,
      createdAt: { $gte: today },
    }).session(session);
    if (game.dailyLimit > 0 && playsToday >= game.dailyLimit) {
      throw new AppError(400, 'GAME_DAILY_LIMIT', `오늘 참여 가능 횟수(${game.dailyLimit}회)를 모두 사용했습니다.`);
    }

    const cfg = (game.config ?? {}) as IGameConfig;
    let won = false;
    let outcome: Record<string, unknown> = {};
    let inputRecord: Record<string, unknown> = {};

    if (game.type === 'number_guess' || game.type === 'lucky_number') {
      const min = cfg.numberMin ?? 1;
      const max = cfg.numberMax ?? 10;
      const guess = requireInt(input.number, '선택한 숫자', min, max);
      const winningNumber = secureRandomInt(min, max);
      won = guess === winningNumber;
      inputRecord = { number: guess };
      outcome = { winningNumber, numberRange: { min, max } };
    } else if (game.type === 'lucky_box') {
      const boxCount = cfg.boxCount ?? 3;
      const selectedBox = requireInt(input.box, '선택한 상자', 1, boxCount);
      const winChance = cfg.winChance ?? 35;
      won = rollPercent(winChance);
      let winningBox = selectedBox;
      if (!won) {
        winningBox = (selectedBox % boxCount) + 1;
      }
      inputRecord = { box: selectedBox };
      outcome = { winningBox, boxCount };
    } else {
      // random_bonus
      const winChance = cfg.winChance ?? 100;
      won = rollPercent(winChance);
      inputRecord = {};
      outcome = {};
    }

    let reward = 0;
    if (won) {
      if (game.type === 'random_bonus') {
        const minReward = cfg.minReward ?? Math.min(50, game.rewardAmount);
        const maxReward = Math.max(minReward, cfg.maxReward ?? game.rewardAmount);
        reward = secureRandomInt(minReward, maxReward);
      } else {
        reward = game.rewardAmount;
      }
    }

    if (reward > 0 && game.dailyRewardLimit > 0) {
      const agg = await GameHistory.aggregate([
        { $match: { userId: profile.discordId, gameId: game._id, createdAt: { $gte: today } } },
        { $group: { _id: null, total: { $sum: '$reward' } } },
      ]).session(session);
      const earnedToday = (agg[0]?.total as number) ?? 0;
      const remaining = Math.max(0, game.dailyRewardLimit - earnedToday);
      reward = Math.min(reward, remaining);
      outcome.dailyRewardRemaining = remaining;
    }

    const user = await ensureUser(profile, session);
    const beforeBalance = user.balance;
    let finalBalance = beforeBalance;
    let transactionId: string | null = null;
    if (reward > 0) {
      const credited = await creditUser({
        discordId: profile.discordId,
        amount: reward,
        type: 'game_reward',
        reason: `${game.name} 보상`,
        metadata: { gameId: game._id.toString(), gameKey: game.key, gameName: game.name, won, outcome },
        requestKey: params.requestKey ? `${params.requestKey}:reward` : null,
        session,
        updateProfile: {
          username: profile.username,
          displayName: profile.displayName ?? null,
          avatar: profile.avatar ?? null,
        },
      });
      finalBalance = credited.user.balance;
      transactionId = credited.transaction._id.toString();
    }
    outcome.reward = reward;
    const now = new Date();
    const [history] = await GameHistory.create(
      [
        {
          userId: profile.discordId,
          gameId: game._id,
          gameKey: game.key,
          gameName: game.name,
          input: inputRecord,
          outcome,
          won,
          reward,
          requestKey: params.requestKey ?? null,
          createdAt: now,
        },
      ],
      { session },
    );

    await writeAdminLog(
      {
        action: 'game_play',
        category: 'economy',
        actor: 'discord_user',
        actorId: profile.discordId,
        targetType: 'game',
        targetId: game._id.toString(),
        targetLabel: game.name,
        before: { balance: beforeBalance },
        after: { balance: finalBalance, won, reward, gameKey: game.key, outcome },
        reason: `게임 참여: ${game.name} | ${won ? '성공' : '실패'} | 보상 ${reward} Poke`,
      },
      session,
    );

    return {
      gameId: game._id.toString(),
      gameKey: game.key,
      gameName: game.name,
      type: game.type,
      won,
      reward,
      input: inputRecord,
      outcome,
      balanceBefore: beforeBalance,
      balance: finalBalance,
      historyId: history._id.toString(),
      transactionId,
      playsToday: playsToday + 1,
      dailyLimit: game.dailyLimit,
    };
  });
}

export async function getUserGameHistory(discordId: string, page = 1, limit = 5) {
  const safePage = Math.max(1, Math.trunc(page));
  const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 50);
  const [rows, total] = await Promise.all([
    GameHistory.find({ userId: discordId }).sort({ createdAt: -1 }).skip((safePage - 1) * safeLimit).limit(safeLimit),
    GameHistory.countDocuments({ userId: discordId }),
  ]);
  return {
    items: rows.map((r) => ({
      id: r._id.toString(),
      gameKey: r.gameKey,
      gameName: r.gameName,
      input: r.input,
      outcome: r.outcome,
      won: r.won,
      reward: r.reward,
      createdAt: r.createdAt,
    })),
    total,
    page: safePage,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
  };
}

export async function getGameStats() {
  const today = todayStartKst();
  const [games, stats] = await Promise.all([
    GameModel.find({}).sort({ createdAt: 1 }),
    GameHistory.aggregate([
      {
        $group: {
          _id: '$gameId',
          totalPlays: { $sum: 1 },
          wins: { $sum: { $cond: ['$won', 1, 0] } },
          totalRewards: { $sum: '$reward' },
          players: { $addToSet: '$userId' },
          todayPlays: { $sum: { $cond: [{ $gte: ['$createdAt', today] }, 1, 0] } },
          todayRewards: { $sum: { $cond: [{ $gte: ['$createdAt', today] }, '$reward', 0] } },
          lastPlayedAt: { $max: '$createdAt' },
        },
      },
    ]),
  ]);
  const map = new Map(stats.map((s) => [String(s._id), s]));
  const perGame = games.map((g) => {
    const s = map.get(g._id.toString());
    return {
      ...gameSnapshot(g),
      stats: {
        totalPlays: (s?.totalPlays as number) ?? 0,
        wins: (s?.wins as number) ?? 0,
        totalRewards: (s?.totalRewards as number) ?? 0,
        uniquePlayers: Array.isArray(s?.players) ? s.players.length : 0,
        todayPlays: (s?.todayPlays as number) ?? 0,
        todayRewards: (s?.todayRewards as number) ?? 0,
        lastPlayedAt: s?.lastPlayedAt ?? null,
      },
    };
  });
  const totals = perGame.reduce(
    (acc, g) => {
      acc.totalPlays += g.stats.totalPlays;
      acc.wins += g.stats.wins;
      acc.totalRewards += g.stats.totalRewards;
      acc.todayPlays += g.stats.todayPlays;
      acc.todayRewards += g.stats.todayRewards;
      return acc;
    },
    { totalPlays: 0, wins: 0, totalRewards: 0, todayPlays: 0, todayRewards: 0 },
  );
  return { games: perGame, totals };
}

export async function listGameHistory(options: { gameId?: string; page?: number; limit?: number } = {}) {
  const page = Math.max(1, Math.trunc(options.page ?? 1));
  const limit = Math.min(Math.max(1, Math.trunc(options.limit ?? 20)), 100);
  const filter: Record<string, unknown> = {};
  if (options.gameId) {
    if (!Types.ObjectId.isValid(options.gameId)) throw badRequest('잘못된 게임 ID입니다.');
    filter.gameId = new Types.ObjectId(options.gameId);
  }
  const [rows, total] = await Promise.all([
    GameHistory.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    GameHistory.countDocuments(filter),
  ]);
  const userIds = [...new Set(rows.map((r) => r.userId))];
  const users = await User.find({ discordId: { $in: userIds } }).lean();
  const userMap = new Map(users.map((u) => [u.discordId, u]));
  return {
    items: rows.map((r) => ({
      id: String(r._id),
      userId: r.userId,
      username: userMap.get(r.userId)?.username ?? '알 수 없음',
      gameKey: r.gameKey,
      gameName: r.gameName,
      input: r.input,
      outcome: r.outcome,
      won: r.won,
      reward: r.reward,
      createdAt: r.createdAt,
    })),
    total,
    page,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}
