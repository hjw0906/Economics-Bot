import type { ClientSession } from 'mongoose';
import { AdminLog, type IAdminLog } from '../models/AdminLog';

export interface AdminLogInput {
  action: string;
  category: IAdminLog['category'];
  actor?: IAdminLog['actor'];
  actorId?: string | null;
  targetType?: string;
  targetId?: string;
  targetLabel?: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  reason?: string | null;
  sessionId?: string | null;
  ip?: string | null;
}

export interface RequestContext {
  sessionId: string | null;
  ip?: string | null;
}

/** Writes an audit log entry. Pass a session to make it part of a transaction. */
export async function writeAdminLog(input: AdminLogInput, session?: ClientSession): Promise<void> {
  const doc = {
    action: input.action,
    category: input.category,
    actor: input.actor ?? 'admin',
    actorId: input.actorId ?? null,
    targetType: input.targetType ?? 'system',
    targetId: input.targetId ?? '',
    targetLabel: input.targetLabel ?? '',
    before: input.before ?? null,
    after: input.after ?? null,
    reason: input.reason ?? null,
    sessionId: input.sessionId ?? null,
    ip: input.ip ?? null,
    createdAt: new Date(),
  };
  if (session) {
    await AdminLog.create([doc], { session });
  } else {
    await AdminLog.create(doc);
  }
}
