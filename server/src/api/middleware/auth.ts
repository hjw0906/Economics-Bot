import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticateAdmin } from '../../services/auth';
import { SESSION_COOKIE_NAME } from '../../config/constants';
import { clientIp } from '../http';
import type { IAdminSession } from '../../models/AdminSession';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Locals {
      adminSession?: IAdminSession;
      clientIp?: string | null;
    }
  }
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/** Verifies the session cookie for every admin API request. */
export async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    res.locals.clientIp = clientIp(req);
    const token = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = await authenticateAdmin(token);
    if (!session) {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: '로그인이 필요합니다. 다시 로그인하세요.' } });
      return;
    }
    res.locals.adminSession = session;
    next();
  } catch (err) {
    next(err);
  }
}

/** CSRF defence: mutating requests must include the session's CSRF token in a header. */
export function requireCsrf(req: Request, res: Response, next: NextFunction): void {
  // Safe methods do not change state and do not need a CSRF token.
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  const session = res.locals.adminSession;
  const header = req.get('x-csrf-token') || '';
  if (!session || !header || !safeEqual(header, session.csrfToken)) {
    res.status(403).json({ error: { code: 'CSRF_INVALID', message: '보안 토큰이 올바르지 않습니다. 페이지를 새로고침한 뒤 다시 시도하세요.' } });
    return;
  }
  next();
}

export const requireAdminWithCsrf = [requireAdmin, requireCsrf];

export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 600,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: '요청이 너무 많습니다. 잠시 후 다시 시도하세요.' } },
});

export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: '로그인 시도가 너무 많습니다. 15분 후에 다시 시도하세요.' } },
});
