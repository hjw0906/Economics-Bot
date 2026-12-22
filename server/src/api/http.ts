import type { Request, Response, NextFunction, RequestHandler } from 'express';
import type { IAdminSession } from '../models/AdminSession';
import type { RequestContext } from '../services/logs';

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function getAdminSession(res: Response): IAdminSession {
  const session = res.locals.adminSession as IAdminSession | undefined;
  if (!session) throw new Error('Admin session missing on a protected route');
  return session;
}

export function getCtx(res: Response): RequestContext {
  const session = getAdminSession(res);
  return { sessionId: session.sessionId, ip: res.locals.clientIp ?? null };
}

export function clientIp(req: Request): string | null {
  return req.ip || req.socket.remoteAddress || null;
}
