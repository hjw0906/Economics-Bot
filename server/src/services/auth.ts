import bcrypt from 'bcryptjs';
import { AdminAccountModel, type IAdminAccount } from '../models/AdminAccount';
import { AdminSessionModel, type IAdminSession } from '../models/AdminSession';
import { env } from '../config/env';
import { AppError, badRequest, validationError } from '../utils/errors';
import { secureToken, sha256 } from '../utils/random';
import { writeAdminLog } from './logs';
import { logger } from '../utils/logger';

const BCRYPT_ROUNDS = 10;
const BCRYPT_HASH_PATTERN = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;
// Dummy hash used to keep timing similar when the username does not exist.
const DUMMY_HASH = '$2a$10$CwTycUXWue0Thq9StjUM0uJ8DPLKXt1FYlwYpQW2G3cAe6oWqKz2u';

interface FailureState {
  count: number;
  firstAt: number;
  lockedUntil: number;
}

const failures = new Map<string, FailureState>();
const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 8;
const LOCK_MS = 15 * 60 * 1000;

function getFailure(key: string, now: number): FailureState {
  const state = failures.get(key);
  if (!state) return { count: 0, firstAt: now, lockedUntil: 0 };
  if (now - state.firstAt > FAILURE_WINDOW_MS && now > state.lockedUntil) {
    failures.delete(key);
    return { count: 0, firstAt: now, lockedUntil: 0 };
  }
  return state;
}

function recordFailure(key: string, now: number): void {
  const state = getFailure(key, now);
  state.count += 1;
  if (now - state.firstAt > FAILURE_WINDOW_MS) {
    state.count = 1;
    state.firstAt = now;
  }
  if (state.count >= MAX_FAILURES) {
    state.lockedUntil = now + LOCK_MS;
  }
  failures.set(key, state);
  if (failures.size > 5000) {
    for (const [k, v] of failures) {
      if (now > v.lockedUntil && now - v.firstAt > FAILURE_WINDOW_MS) failures.delete(k);
    }
  }
}

function clearFailures(key: string): void {
  failures.delete(key);
}

export function validateNewPassword(password: unknown): string {
  if (typeof password !== 'string') throw validationError('비밀번호는 문자열이어야 합니다.');
  if (password.length < 8 || password.length > 128) {
    throw validationError('비밀번호는 8자 이상 128자 이하여야 합니다.');
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    throw validationError('비밀번호는 영문과 숫자를 모두 포함해야 합니다.');
  }
  return password;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

/** Creates the single shared admin account once, from environment variables. */
export async function initAdminAccount(): Promise<void> {
  const existing = await AdminAccountModel.findOne({});
  if (existing) {
    logger.info('Admin account already exists; skipping initial creation');
    return;
  }
  const username = env.adminUsername.trim();
  const hash = env.adminPasswordHash.trim();
  if (!username || !hash) {
    logger.warn('ADMIN_USERNAME or ADMIN_PASSWORD_HASH is not set. The dashboard login is unavailable until they are set.');
    return;
  }
  if (!BCRYPT_HASH_PATTERN.test(hash)) {
    throw new Error('ADMIN_PASSWORD_HASH must be a bcrypt hash (starts with $2a$, $2b$ or $2y$).');
  }
  try {
    await AdminAccountModel.create({ username, passwordHash: hash });
    await writeAdminLog({
      action: 'admin_account_created',
      category: 'system',
      actor: 'system',
      targetType: 'admin_account',
      targetId: username,
      targetLabel: username,
      before: null,
      after: { username },
      reason: 'Initial admin account created from environment variables',
    });
    logger.info('Initial admin account created', { username });
  } catch (err: any) {
    if (err?.code !== 11000) throw err;
  }
}

export async function getAdminAccount(): Promise<IAdminAccount | null> {
  return AdminAccountModel.findOne({});
}

export interface LoginResult {
  token: string;
  session: IAdminSession;
}

export async function loginAdmin(params: {
  username: unknown;
  password: unknown;
  ip: string | null;
  userAgent: string | null;
}): Promise<LoginResult> {
  const username = typeof params.username === 'string' ? params.username.trim() : '';
  const password = typeof params.password === 'string' ? params.password : '';
  if (!username || !password) {
    throw badRequest('아이디와 비밀번호를 입력하세요.');
  }
  const now = Date.now();
  const failKey = `${params.ip ?? 'unknown'}|${username.toLowerCase()}`;
  const state = getFailure(failKey, now);
  if (state.lockedUntil > now) {
    const minutes = Math.ceil((state.lockedUntil - now) / 60000);
    throw new AppError(429, 'TOO_MANY_ATTEMPTS', `로그인 실패가 너무 많습니다. ${minutes}분 후에 다시 시도하세요.`);
  }

  const account = await getAdminAccount();
  let passwordOk = false;
  if (account && account.username === username) {
    passwordOk = await bcrypt.compare(password, account.passwordHash);
  } else {
    await bcrypt.compare(password, DUMMY_HASH);
  }

  if (!account || !passwordOk) {
    recordFailure(failKey, now);
    await writeAdminLog({
      action: 'admin_login_failed',
      category: 'auth',
      actor: 'admin',
      targetType: 'admin_account',
      targetId: username.slice(0, 64),
      targetLabel: username.slice(0, 64),
      before: null,
      after: { success: false },
      reason: '로그인 실패',
      ip: params.ip,
    });
    throw new AppError(401, 'INVALID_CREDENTIALS', '아이디 또는 비밀번호가 올바르지 않습니다.');
  }

  clearFailures(failKey);
  const token = secureToken(32);
  const sessionId = secureToken(12);
  const csrfToken = secureToken(24);
  const expiresAt = new Date(now + env.sessionTtlHours * 60 * 60 * 1000);
  const session = await AdminSessionModel.create({
    sessionId,
    tokenHash: sha256(token),
    csrfToken,
    username: account.username,
    ip: params.ip,
    userAgent: params.userAgent ? params.userAgent.slice(0, 300) : null,
    createdAt: new Date(now),
    lastSeenAt: new Date(now),
    expiresAt,
    revokedAt: null,
  });

  await writeAdminLog({
    action: 'admin_login',
    category: 'auth',
    actor: 'admin',
    targetType: 'admin_account',
    targetId: account.username,
    targetLabel: account.username,
    before: null,
    after: { success: true, expiresAt },
    reason: '관리자 로그인',
    sessionId,
    ip: params.ip,
  });

  return { token, session };
}

export async function authenticateAdmin(token: string | undefined | null): Promise<IAdminSession | null> {
  if (!token) return null;
  const tokenHash = sha256(token);
  const session = await AdminSessionModel.findOne({ tokenHash });
  if (!session) return null;
  if (session.revokedAt) return null;
  const now = new Date();
  if (session.expiresAt.getTime() <= now.getTime()) return null;
  const account = await getAdminAccount();
  if (!account || account.username !== session.username) return null;
  // Throttle lastSeenAt writes.
  if (now.getTime() - session.lastSeenAt.getTime() > 60 * 1000) {
    await AdminSessionModel.updateOne({ _id: session._id }, { $set: { lastSeenAt: now } });
  }
  return session;
}

export async function logoutAdmin(session: IAdminSession, ip: string | null): Promise<void> {
  await AdminSessionModel.updateOne({ _id: session._id }, { $set: { revokedAt: new Date() } });
  await writeAdminLog({
    action: 'admin_logout',
    category: 'auth',
    actor: 'admin',
    targetType: 'admin_account',
    targetId: session.username,
    targetLabel: session.username,
    before: null,
    after: { loggedOut: true },
    reason: '관리자 로그아웃',
    sessionId: session.sessionId,
    ip,
  });
}

export async function changeAdminPassword(params: {
  session: IAdminSession;
  currentPassword: unknown;
  newPassword: unknown;
  ip: string | null;
}): Promise<void> {
  const currentPassword = typeof params.currentPassword === 'string' ? params.currentPassword : '';
  if (!currentPassword) throw badRequest('현재 비밀번호를 입력하세요.');
  const newPassword = validateNewPassword(params.newPassword);
  if (currentPassword === newPassword) throw badRequest('새 비밀번호는 현재 비밀번호와 달라야 합니다.');

  const account = await getAdminAccount();
  if (!account) throw new AppError(500, 'ACCOUNT_MISSING', '관리자 계정을 찾을 수 없습니다.');
  const ok = await bcrypt.compare(currentPassword, account.passwordHash);
  if (!ok) {
    throw new AppError(401, 'INVALID_CURRENT_PASSWORD', '현재 비밀번호가 올바르지 않습니다.');
  }
  const newHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  const beforeChangedAt = account.passwordChangedAt;
  account.passwordHash = newHash;
  account.passwordChangedAt = new Date();
  await account.save();

  await writeAdminLog({
    action: 'password_change',
    category: 'auth',
    actor: 'admin',
    targetType: 'admin_account',
    targetId: account.username,
    targetLabel: account.username,
    before: { passwordChangedAt: beforeChangedAt },
    after: { passwordChangedAt: account.passwordChangedAt },
    reason: '관리자 비밀번호 변경',
    sessionId: params.session.sessionId,
    ip: params.ip,
  });
}
