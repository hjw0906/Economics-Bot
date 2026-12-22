import type { Request, Response, NextFunction } from 'express';
import { AppError } from '../../utils/errors';
import { logger, errorMeta } from '../../utils/logger';

export function apiNotFound(req: Request, res: Response): void {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'API 경로를 찾을 수 없습니다.' } });
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: any, req: Request, res: Response, _next: NextFunction): void {
  if (res.headersSent) return;
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    return;
  }
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'INVALID_JSON', message: '요청 본문이 올바른 JSON이 아닙니다.' } });
    return;
  }
  if (err?.type === 'entity.too.large') {
    res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: '요청 본문이 너무 큽니다.' } });
    return;
  }
  if (err?.name === 'ValidationError' || err?.name === 'CastError') {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: '입력값이 올바르지 않습니다.' } });
    return;
  }
  if (err?.code === 11000) {
    res.status(409).json({ error: { code: 'DUPLICATE', message: '이미 존재하는 데이터입니다.' } });
    return;
  }
  if (err?.code === 'DUPLICATE_REQUEST' || err?.codeName === 'DuplicateRequest') {
    res.status(409).json({ error: { code: 'DUPLICATE_REQUEST', message: '이미 처리된 요청입니다.' } });
    return;
  }
  logger.error('Unhandled API error', { method: req.method, path: req.path, ...errorMeta(err) });
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: '서버 오류가 발생했습니다. 잠시 후 다시 시도하세요.' } });
}
