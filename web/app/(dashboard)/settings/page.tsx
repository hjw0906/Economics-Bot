'use client';

import { useCallback, useEffect, useState } from 'react';
import { Database, Download, KeyRound, RefreshCw, Server, Trash2 } from 'lucide-react';
import { api, errorMessage } from '@/services/api';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  Field,
  Input,
  LoadingBlock,
  PageHeader,
  Toggle,
} from '@/components/ui';
import ConfirmDialog from '@/components/ConfirmDialog';
import { useToast } from '@/components/Toast';
import { formatBytes, formatDate } from '@/lib/format';

interface Me {
  username: string;
  sessionId: string;
  expiresAt: string;
  passwordChangedAt: string | null;
}

interface SystemSettings {
  stockPriceChangeEnabled: boolean;
  stockUpdateIntervalMinutes: number;
  backupEnabled: boolean;
  backupIntervalHours: number;
  lastStockUpdateAt: string | null;
  lastBackupAt: string | null;
}

interface BackupItem {
  id: string;
  label: string;
  collections: Array<{ name: string; count: number }>;
  sizeBytes: number;
  createdBy: string | null;
  createdAt: string;
}

export default function SettingsPage() {
  const toast = useToast();
  const [me, setMe] = useState<Me | null>(null);
  const [system, setSystem] = useState<SystemSettings | null>(null);
  const [backups, setBackups] = useState<BackupItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingSystem, setSavingSystem] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  const [creatingBackup, setCreatingBackup] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<BackupItem | null>(null);
  const [deletingBackup, setDeletingBackup] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [meRes, systemRes, backupRes] = await Promise.all([
        api<Me>('/api/auth/me'),
        api<SystemSettings>('/api/system-settings'),
        api<{ items: BackupItem[] }>('/api/backups'),
      ]);
      setMe(meRes);
      setSystem(systemRes);
      setBackups(backupRes.items);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword || !newPassword || !confirmPassword) {
      toast.error('모든 비밀번호 입력란을 채우세요.');
      return;
    }
    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      toast.error('새 비밀번호는 8자 이상이며 영문과 숫자를 모두 포함해야 합니다.');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('새 비밀번호와 확인 값이 일치하지 않습니다.');
      return;
    }
    if (newPassword === currentPassword) {
      toast.error('새 비밀번호는 현재 비밀번호와 달라야 합니다.');
      return;
    }
    setChangingPassword(true);
    try {
      await api('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      toast.success('비밀번호가 변경되었습니다. 다른 세션은 그대로 유지됩니다.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setChangingPassword(false);
    }
  };

  const saveSystem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!system) return;
    setSavingSystem(true);
    try {
      const res = await api<SystemSettings>('/api/system-settings', {
        method: 'PUT',
        body: {
          stockPriceChangeEnabled: system.stockPriceChangeEnabled,
          stockUpdateIntervalMinutes: Number(system.stockUpdateIntervalMinutes),
          backupEnabled: system.backupEnabled,
          backupIntervalHours: Number(system.backupIntervalHours),
        },
      });
      setSystem(res);
      toast.success('시스템 설정이 저장되었습니다.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSavingSystem(false);
    }
  };

  const createBackup = async () => {
    setCreatingBackup(true);
    try {
      await api('/api/backups', { method: 'POST' });
      toast.success('백업이 생성되었습니다.');
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setCreatingBackup(false);
    }
  };

  const confirmDeleteBackup = async () => {
    if (!deleteTarget) return;
    setDeletingBackup(true);
    try {
      await api(`/api/backups/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success('백업이 삭제되었습니다.');
      setDeleteTarget(null);
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeletingBackup(false);
    }
  };

  return (
    <div>
      <PageHeader title="설정 · 백업" description="관리자 비밀번호, 시스템 설정, 데이터 백업을 관리합니다." />

      {error ? <ErrorBanner message={error} onRetry={load} /> : null}
      {loading ? <LoadingBlock /> : null}

      {!loading && system ? (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          <div className="space-y-5">
            <Card title="관리자 계정 정보">
              {me ? (
                <dl className="space-y-2.5 text-sm">
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500">관리자 아이디</dt>
                    <dd className="font-medium text-slate-900">{me.username}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500">현재 세션 식별자</dt>
                    <dd>
                      <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700" title={me.sessionId}>
                        {me.sessionId}
                      </code>
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500">세션 만료</dt>
                    <dd className="text-slate-700">{formatDate(me.expiresAt)}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500">비밀번호 마지막 변경</dt>
                    <dd className="text-slate-700">{me.passwordChangedAt ? formatDate(me.passwordChangedAt) : '초기 설정 이후 변경 없음'}</dd>
                  </div>
                </dl>
              ) : null}
              <p className="mt-4 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-500">
                관리자 계정은 시스템 전체에 하나만 존재하는 공용 계정입니다. 각 로그인은 독립적인 세션으로 관리되며, 한 사람이 로그아웃하거나 로그인해도
                다른 사람의 세션은 종료되지 않습니다.
              </p>
            </Card>

            <Card title="비밀번호 변경" description="변경한 비밀번호는 bcrypt로 해시되어 저장됩니다.">
              <form onSubmit={changePassword} className="space-y-4">
                <Field label="현재 비밀번호">
                  <Input type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
                </Field>
                <Field label="새 비밀번호" hint="8자 이상, 영문과 숫자 포함">
                  <Input type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
                </Field>
                <Field label="새 비밀번호 확인">
                  <Input type="password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
                </Field>
                <Button type="submit" loading={changingPassword}>
                  <KeyRound className="h-4 w-4" /> 비밀번호 변경
                </Button>
              </form>
            </Card>
          </div>

          <div className="space-y-5">
            <Card title="시스템 설정" description="주식 가격 변동과 자동 백업 주기를 설정합니다.">
              <form onSubmit={saveSystem} className="space-y-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <Toggle
                    checked={system.stockPriceChangeEnabled}
                    onChange={(v) => setSystem({ ...system, stockPriceChangeEnabled: v })}
                    label="주식 가격 자동 변동"
                    description="전체 주식 시장의 자동 가격 갱신을 켜거나 끕니다."
                  />
                </div>
                <Field label="주식 가격 변동 주기 (분)" hint="1 ~ 1440분">
                  <Input
                    type="number"
                    min={1}
                    max={1440}
                    value={system.stockUpdateIntervalMinutes}
                    onChange={(e) => setSystem({ ...system, stockUpdateIntervalMinutes: Number(e.target.value) })}
                  />
                </Field>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <Toggle
                    checked={system.backupEnabled}
                    onChange={(v) => setSystem({ ...system, backupEnabled: v })}
                    label="정기 자동 백업"
                    description="MongoDB 안에 최신 7개 스냅샷을 보관합니다."
                  />
                </div>
                <Field label="자동 백업 주기 (시간)" hint="1 ~ 168시간">
                  <Input
                    type="number"
                    min={1}
                    max={168}
                    value={system.backupIntervalHours}
                    onChange={(e) => setSystem({ ...system, backupIntervalHours: Number(e.target.value) })}
                  />
                </Field>
                <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-500">
                  <span>마지막 가격 갱신: {system.lastStockUpdateAt ? formatDate(system.lastStockUpdateAt) : '없음'}</span>
                  <span>마지막 백업: {system.lastBackupAt ? formatDate(system.lastBackupAt) : '없음'}</span>
                </div>
                <Button type="submit" loading={savingSystem}>
                  <Server className="h-4 w-4" /> 시스템 설정 저장
                </Button>
              </form>
            </Card>

            <Card
              title="데이터 백업"
              description="Users, Transactions, 주식, 상점, 게임, 설정 등 주요 컬렉션을 JSON으로 내보냅니다."
              actions={
                <Button size="sm" onClick={createBackup} loading={creatingBackup}>
                  <Database className="h-3.5 w-3.5" /> 지금 백업
                </Button>
              }
              bodyClassName="p-0"
            >
              {backups.length === 0 ? (
                <div className="p-5">
                  <EmptyState
                    title="저장된 백업이 없습니다"
                    description="지금 백업 버튼을 누르거나 자동 백업 주기를 기다리세요. 백업은 MongoDB 안에 최대 7개까지 보관됩니다."
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-100">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className="table-th">생성 시간</th>
                        <th className="table-th">구분</th>
                        <th className="table-th text-right">크기</th>
                        <th className="table-th">포함 컬렉션</th>
                        <th className="table-th"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {backups.map((b) => (
                        <tr key={b.id}>
                          <td className="table-td whitespace-nowrap text-xs text-slate-500">{formatDate(b.createdAt)}</td>
                          <td className="table-td">
                            <Badge tone={b.label === 'manual' ? 'indigo' : 'slate'}>{b.label === 'manual' ? '수동' : '자동'}</Badge>
                          </td>
                          <td className="table-td whitespace-nowrap text-right text-xs">{formatBytes(b.sizeBytes)}</td>
                          <td className="table-td text-xs text-slate-500">
                            {b.collections.length}개 컬렉션 · {b.collections.reduce((s, c) => s + c.count, 0).toLocaleString('ko-KR')}개 문서
                          </td>
                          <td className="table-td">
                            <div className="flex justify-end gap-1">
                              <a
                                href={`/api/backups/${b.id}/download`}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Download className="h-3.5 w-3.5" /> 다운로드
                              </a>
                              <Button size="sm" variant="ghost" className="text-red-600 hover:bg-red-50" onClick={() => setDeleteTarget(b)}>
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
                <RefreshCw className="mr-1 inline h-3 w-3" />
                백업은 MongoDB Atlas 무료 티어 제약을 고려해 14MB 이하로 제한되며, 관리자 로그·세션은 포함하지 않습니다. Atlas 자체 백업도 함께 사용하는
                것을 권장합니다.
              </div>
            </Card>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="백업 삭제"
        message={`${deleteTarget ? formatDate(deleteTarget.createdAt) : ''}에 생성된 백업을 삭제하시겠습니까?`}
        loading={deletingBackup}
        onConfirm={confirmDeleteBackup}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
