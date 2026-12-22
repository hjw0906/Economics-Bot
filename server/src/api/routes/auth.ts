import { Router } from 'express';
import { env } from '../../config/env';
import { SESSION_COOKIE_NAME } from '../../config/constants';
import { asyncHandler, getAdminSession, clientIp } from '../http';
import { requireAdmin, requireCsrf, loginLimiter } from '../middleware/auth';
import { loginAdmin, logoutAdmin, changeAdminPassword, getAdminAccount } from '../../services/auth';

export const authRouter = Router();

function cookieOptions() {
  return {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: 'lax' as const,
    path: '/',
  };
}

authRouter.post(
  '/login',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const { username, password } = req.body ?? {};
    const { token, session } = await loginAdmin({
      username,
      password,
      ip: clientIp(req),
      userAgent: req.get('user-agent') ?? null,
    });
    const maxAge = Math.max(0, session.expiresAt.getTime() - Date.now());
    res.cookie(SESSION_COOKIE_NAME, token, { ...cookieOptions(), maxAge });
    res.json({
      username: session.username,
      csrfToken: session.csrfToken,
      sessionId: session.sessionId,
      expiresAt: session.expiresAt,
    });
  }),
);

authRouter.post(
  '/logout',
  requireAdmin,
  requireCsrf,
  asyncHandler(async (_req, res) => {
    const session = getAdminSession(res);
    await logoutAdmin(session, res.locals.clientIp ?? null);
    res.clearCookie(SESSION_COOKIE_NAME, cookieOptions());
    res.json({ ok: true });
  }),
);

authRouter.get(
  '/me',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const session = getAdminSession(res);
    const account = await getAdminAccount();
    res.json({
      username: session.username,
      csrfToken: session.csrfToken,
      sessionId: session.sessionId,
      expiresAt: session.expiresAt,
      passwordChangedAt: account?.passwordChangedAt ?? null,
    });
  }),
);

authRouter.post(
  '/change-password',
  requireAdmin,
  requireCsrf,
  asyncHandler(async (req, res) => {
    const session = getAdminSession(res);
    const { currentPassword, newPassword } = req.body ?? {};
    await changeAdminPassword({
      session,
      currentPassword,
      newPassword,
      ip: res.locals.clientIp ?? null,
    });
    res.json({ ok: true, message: '비밀번호가 변경되었습니다.' });
  }),
);
