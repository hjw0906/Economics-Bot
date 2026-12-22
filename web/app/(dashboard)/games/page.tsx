'use client';

import { useCallback, useEffect, useState } from 'react';
import { Gamepad2, Pencil, Plus, Trash2 } from 'lucide-react';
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
  Modal,
  PageHeader,
  Pagination,
  Select,
  TextArea,
  Toggle,
} from '@/components/ui';
import ConfirmDialog from '@/components/ConfirmDialog';
import { useToast } from '@/components/Toast';
import { formatDate, formatNumber } from '@/lib/format';
import { GAME_CONDITION_LABELS, GAME_TYPE_LABELS } from '@/lib/labels';

interface GameStats {
  totalPlays: number;
  wins: number;
  totalRewards: number;
  uniquePlayers: number;
  todayPlays: number;
  todayRewards: number;
  lastPlayedAt: string | null;
}

interface Game {
  id: string;
  key: string;
  name: string;
  description: string;
  type: string;
  enabled: boolean;
  rewardAmount: number;
  rewardCondition: string;
  config: Record<string, number>;
  dailyLimit: number;
  dailyRewardLimit: number;
  stats: GameStats;
}

interface Totals {
  totalPlays: number;
  wins: number;
  totalRewards: number;
  todayPlays: number;
  todayRewards: number;
}

interface GameHistoryItem {
  id: string;
  userId: string;
  username: string;
  gameKey: string;
  gameName: string;
  input: Record<string, unknown>;
  outcome: Record<string, unknown>;
  won: boolean;
  reward: number;
  createdAt: string;
}

interface GameForm {
  id?: string;
  key: string;
  name: string;
  description: string;
  type: string;
  enabled: boolean;
  rewardAmount: string;
  rewardCondition: string;
  numberMin: string;
  numberMax: string;
  boxCount: string;
  winChance: string;
  minReward: string;
  maxReward: string;
  dailyLimit: string;
  dailyRewardLimit: string;
}

const EMPTY_FORM: GameForm = {
  key: '',
  name: '',
  description: '',
  type: 'number_guess',
  enabled: true,
  rewardAmount: '300',
  rewardCondition: 'exact_match',
  numberMin: '1',
  numberMax: '10',
  boxCount: '3',
  winChance: '35',
  minReward: '50',
  maxReward: '300',
  dailyLimit: '5',
  dailyRewardLimit: '3000',
};

function isNumberGame(type: string): boolean {
  return type === 'number_guess' || type === 'lucky_number';
}

function defaultConditionFor(type: string): string {
  return isNumberGame(type) ? 'exact_match' : 'chance';
}

export default function GamesPage() {
  const toast = useToast();
  const [games, setGames] = useState<Game[]>([]);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<GameForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Game | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [history, setHistory] = useState<GameHistoryItem[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyTotalPages, setHistoryTotalPages] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyGameId, setHistoryGameId] = useState('');
  const [historyLoading, setHistoryLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api<{ games: Game[]; totals: Totals }>('/api/games');
      setGames(res.games);
      setTotals(res.totals);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadHistory = useCallback(async (page: number, gameId: string) => {
    setHistoryLoading(true);
    try {
      const res = await api<{ items: GameHistoryItem[]; total: number; page: number; totalPages: number }>('/api/games/history', {
        query: { page, limit: 15, gameId: gameId || undefined },
      });
      setHistory(res.items);
      setHistoryTotal(res.total);
      setHistoryPage(res.page);
      setHistoryTotalPages(res.totalPages);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setHistoryLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void loadHistory(historyPage, historyGameId);
  }, [loadHistory, historyPage, historyGameId]);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setFormOpen(true);
  };

  const openEdit = (game: Game) => {
    const cfg = game.config ?? {};
    setForm({
      id: game.id,
      key: game.key,
      name: game.name,
      description: game.description,
      type: game.type,
      enabled: game.enabled,
      rewardAmount: String(game.rewardAmount),
      rewardCondition: game.rewardCondition,
      numberMin: String(cfg.numberMin ?? 1),
      numberMax: String(cfg.numberMax ?? 10),
      boxCount: String(cfg.boxCount ?? 3),
      winChance: String(cfg.winChance ?? 35),
      minReward: String(cfg.minReward ?? 50),
      maxReward: String(cfg.maxReward ?? 300),
      dailyLimit: String(game.dailyLimit),
      dailyRewardLimit: String(game.dailyRewardLimit),
    });
    setFormOpen(true);
  };

  const buildConfig = (): Record<string, number> => {
    if (isNumberGame(form.type)) {
      return { numberMin: Number(form.numberMin), numberMax: Number(form.numberMax) };
    }
    if (form.type === 'lucky_box') {
      return { boxCount: Number(form.boxCount), winChance: Number(form.winChance) };
    }
    return { winChance: Number(form.winChance), minReward: Number(form.minReward), maxReward: Number(form.maxReward) };
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload: Record<string, unknown> = {
      name: form.name.trim(),
      description: form.description.trim(),
      type: form.type,
      enabled: form.enabled,
      rewardAmount: Number(form.rewardAmount),
      rewardCondition: isNumberGame(form.type) ? 'exact_match' : form.rewardCondition,
      config: buildConfig(),
      dailyLimit: Number(form.dailyLimit),
      dailyRewardLimit: Number(form.dailyRewardLimit),
    };
    if (!form.id) payload.key = form.key.trim().toLowerCase();
    if (!payload.name) {
      toast.error('게임 이름을 입력하세요.');
      return;
    }
    setSaving(true);
    try {
      if (form.id) {
        await api(`/api/games/${form.id}`, { method: 'PUT', body: payload });
        toast.success('게임이 수정되었습니다.');
      } else {
        await api('/api/games', { method: 'POST', body: payload });
        toast.success('게임이 추가되었습니다.');
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleEnabled = async (game: Game) => {
    try {
      await api(`/api/games/${game.id}`, { method: 'PUT', body: { enabled: !game.enabled } });
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/api/games/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success('게임이 삭제되었습니다.');
      setDeleteTarget(null);
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="게임 관리"
        description="미니 게임의 활성화, 보상, 참여 제한을 설정하고 통계와 기록을 확인합니다."
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" /> 게임 추가
          </Button>
        }
      />

      {error ? <ErrorBanner message={error} onRetry={load} /> : null}

      {totals ? (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div className="card-base p-4">
            <p className="text-xs text-slate-500">전체 참여</p>
            <p className="mt-1 text-xl font-bold text-slate-900">{formatNumber(totals.totalPlays)}회</p>
          </div>
          <div className="card-base p-4">
            <p className="text-xs text-slate-500">전체 성공</p>
            <p className="mt-1 text-xl font-bold text-emerald-600">{formatNumber(totals.wins)}회</p>
          </div>
          <div className="card-base p-4">
            <p className="text-xs text-slate-500">누적 보상</p>
            <p className="mt-1 text-xl font-bold text-brand-700">{formatNumber(totals.totalRewards)} Poke</p>
          </div>
          <div className="card-base p-4">
            <p className="text-xs text-slate-500">오늘 참여</p>
            <p className="mt-1 text-xl font-bold text-slate-900">{formatNumber(totals.todayPlays)}회</p>
          </div>
          <div className="card-base p-4">
            <p className="text-xs text-slate-500">오늘 보상</p>
            <p className="mt-1 text-xl font-bold text-amber-600">{formatNumber(totals.todayRewards)} Poke</p>
          </div>
        </div>
      ) : null}

      <Card title="게임 목록 및 통계" bodyClassName="p-0">
        {loading ? (
          <LoadingBlock />
        ) : games.length === 0 ? (
          <div className="p-5">
            <EmptyState title="등록된 게임이 없습니다" description="게임 추가 버튼으로 첫 게임을 등록하세요." />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100">
              <thead className="bg-slate-50">
                <tr>
                  <th className="table-th">게임</th>
                  <th className="table-th">보상 설정</th>
                  <th className="table-th">참여 제한</th>
                  <th className="table-th text-right">참여 / 성공</th>
                  <th className="table-th text-right">누적 보상</th>
                  <th className="table-th text-right">참여자</th>
                  <th className="table-th">상태</th>
                  <th className="table-th"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {games.map((g) => (
                  <tr key={g.id} className="hover:bg-slate-50/60">
                    <td className="table-td">
                      <p className="flex items-center gap-1.5 font-semibold text-slate-900">
                        <Gamepad2 className="h-4 w-4 text-brand-500" /> {g.name}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {g.key} · {GAME_TYPE_LABELS[g.type] ?? g.type}
                      </p>
                    </td>
                    <td className="table-td text-xs">
                      <p>보상 {formatNumber(g.rewardAmount)} Poke</p>
                      <p className="text-slate-500">{GAME_CONDITION_LABELS[g.rewardCondition] ?? g.rewardCondition}</p>
                      {g.type === 'random_bonus' ? (
                        <p className="text-slate-500">
                          실제 지급 {formatNumber(g.config.minReward ?? 0)} ~ {formatNumber(g.config.maxReward ?? 0)} Poke
                        </p>
                      ) : null}
                      {!isNumberGame(g.type) ? <p className="text-slate-500">당첨 확률 {g.config.winChance ?? 0}%</p> : null}
                      {isNumberGame(g.type) ? (
                        <p className="text-slate-500">
                          숫자 범위 {g.config.numberMin ?? 1} ~ {g.config.numberMax ?? 10}
                        </p>
                      ) : null}
                      {g.type === 'lucky_box' ? <p className="text-slate-500">상자 {g.config.boxCount ?? 3}개</p> : null}
                    </td>
                    <td className="table-td text-xs text-slate-600">
                      <p>일일 {g.dailyLimit > 0 ? `${g.dailyLimit}회` : '무제한'}</p>
                      <p>일일 보상 한도 {g.dailyRewardLimit > 0 ? `${formatNumber(g.dailyRewardLimit)} Poke` : '무제한'}</p>
                    </td>
                    <td className="table-td text-right text-xs">
                      <p className="font-semibold text-slate-800">{formatNumber(g.stats.totalPlays)} / {formatNumber(g.stats.wins)}</p>
                      <p className="text-slate-500">
                        오늘 {formatNumber(g.stats.todayPlays)}회 · 보상 {formatNumber(g.stats.todayRewards)}
                      </p>
                    </td>
                    <td className="table-td text-right font-medium">{formatNumber(g.stats.totalRewards)}</td>
                    <td className="table-td text-right">{formatNumber(g.stats.uniquePlayers)}명</td>
                    <td className="table-td">
                      <button onClick={() => toggleEnabled(g)} title="클릭하여 활성/비활성 전환">
                        <Badge tone={g.enabled ? 'green' : 'slate'}>{g.enabled ? '활성' : '비활성'}</Badge>
                      </button>
                    </td>
                    <td className="table-td">
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="secondary" onClick={() => openEdit(g)} title="수정">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="sm" variant="ghost" className="text-red-600 hover:bg-red-50" onClick={() => setDeleteTarget(g)} title="삭제">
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
      </Card>

      <Card
        className="mt-5"
        title="게임 참여 기록"
        description="게임 결과와 보상 지급 내역입니다."
        actions={
          <Select
            className="w-48"
            value={historyGameId}
            onChange={(e) => {
              setHistoryPage(1);
              setHistoryGameId(e.target.value);
            }}
          >
            <option value="">전체 게임</option>
            {games.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </Select>
        }
        bodyClassName="p-0"
      >
        {historyLoading ? (
          <LoadingBlock />
        ) : history.length === 0 ? (
          <div className="p-5">
            <EmptyState title="게임 참여 기록이 없습니다" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100">
              <thead className="bg-slate-50">
                <tr>
                  <th className="table-th">시간</th>
                  <th className="table-th">이용자</th>
                  <th className="table-th">게임</th>
                  <th className="table-th">입력</th>
                  <th className="table-th">결과</th>
                  <th className="table-th text-right">보상</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((h) => (
                  <tr key={h.id}>
                    <td className="table-td whitespace-nowrap text-xs text-slate-500">{formatDate(h.createdAt)}</td>
                    <td className="table-td whitespace-nowrap font-medium">{h.username}</td>
                    <td className="table-td whitespace-nowrap">{h.gameName}</td>
                    <td className="table-td whitespace-nowrap text-xs text-slate-500">
                      {Object.entries(h.input ?? {}).map(([k, v]) => `${k === 'number' ? '숫자' : k === 'box' ? '상자' : k}: ${v}`).join(', ') || '-'}
                    </td>
                    <td className="table-td whitespace-nowrap text-xs">
                      <Badge tone={h.won ? 'green' : 'slate'}>{h.won ? '성공' : '실패'}</Badge>{' '}
                      <span className="text-slate-500">
                        {h.outcome?.winningNumber !== undefined
                          ? `정답 ${h.outcome.winningNumber}`
                          : h.outcome?.winningBox !== undefined
                            ? `당첨 상자 ${h.outcome.winningBox}`
                            : ''}
                      </span>
                    </td>
                    <td className="table-td whitespace-nowrap text-right font-medium">{formatNumber(h.reward)} Poke</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="px-4 pb-4">
          <Pagination page={historyPage} totalPages={historyTotalPages} total={historyTotal} onChange={(p) => setHistoryPage(p)} />
        </div>
      </Card>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={form.id ? '게임 수정' : '게임 추가'}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={saving}>
              취소
            </Button>
            <Button type="submit" form="game-form" loading={saving}>
              {form.id ? '수정 저장' : '게임 추가'}
            </Button>
          </>
        }
      >
        <form id="game-form" onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="게임 키" hint={form.id ? '게임 키는 변경할 수 없습니다.' : '영문 소문자, 숫자, 밑줄(_) 2~40자'}>
            <Input
              value={form.key}
              onChange={(e) => setForm({ ...form, key: e.target.value.toLowerCase() })}
              disabled={Boolean(form.id)}
              required={!form.id}
              maxLength={40}
            />
          </Field>
          <Field label="게임 이름">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={60} required />
          </Field>
          <Field label="게임 설명" className="sm:col-span-2">
            <TextArea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={500} />
          </Field>
          <Field label="게임 유형">
            <Select
              value={form.type}
              onChange={(e) => {
                const type = e.target.value;
                setForm({ ...form, type, rewardCondition: defaultConditionFor(type) });
              }}
              disabled={Boolean(form.id)}
            >
              {Object.entries(GAME_TYPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="기본 보상 금액 (Poke)" hint={form.type === 'random_bonus' ? '랜덤 보너스 게임은 아래 최소/최대 보상 범위를 사용합니다.' : undefined}>
            <Input type="number" min={0} step={1} value={form.rewardAmount} onChange={(e) => setForm({ ...form, rewardAmount: e.target.value })} required />
          </Field>
          <Field label="보상 지급 조건">
            <Select
              value={isNumberGame(form.type) ? 'exact_match' : form.rewardCondition}
              onChange={(e) => setForm({ ...form, rewardCondition: e.target.value })}
              disabled={isNumberGame(form.type)}
            >
              {isNumberGame(form.type) ? (
                <option value="exact_match">정답 일치 시 지급</option>
              ) : (
                <>
                  <option value="chance">확률에 따라 지급</option>
                  <option value="always">항상 지급</option>
                </>
              )}
            </Select>
          </Field>
          {isNumberGame(form.type) ? (
            <>
              <Field label="숫자 최솟값">
                <Input type="number" min={1} step={1} value={form.numberMin} onChange={(e) => setForm({ ...form, numberMin: e.target.value })} required />
              </Field>
              <Field label="숫자 최댓값">
                <Input type="number" min={2} step={1} value={form.numberMax} onChange={(e) => setForm({ ...form, numberMax: e.target.value })} required />
              </Field>
            </>
          ) : null}
          {form.type === 'lucky_box' ? (
            <>
              <Field label="상자 개수 (2 ~ 5)">
                <Input type="number" min={2} max={5} step={1} value={form.boxCount} onChange={(e) => setForm({ ...form, boxCount: e.target.value })} required />
              </Field>
              <Field label="당첨 확률 (%)" hint={form.rewardCondition === 'always' ? '항상 지급 조건에서는 100%로 적용됩니다.' : undefined}>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step="0.1"
                  value={form.winChance}
                  onChange={(e) => setForm({ ...form, winChance: e.target.value })}
                  disabled={form.rewardCondition === 'always'}
                  required
                />
              </Field>
            </>
          ) : null}
          {form.type === 'random_bonus' ? (
            <>
              <Field label="당첨 확률 (%)" hint={form.rewardCondition === 'always' ? '항상 지급 조건에서는 100%로 적용됩니다.' : undefined}>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step="0.1"
                  value={form.winChance}
                  onChange={(e) => setForm({ ...form, winChance: e.target.value })}
                  disabled={form.rewardCondition === 'always'}
                  required
                />
              </Field>
              <Field label="최소 보상 (Poke)">
                <Input type="number" min={0} step={1} value={form.minReward} onChange={(e) => setForm({ ...form, minReward: e.target.value })} required />
              </Field>
              <Field label="최대 보상 (Poke)">
                <Input type="number" min={0} step={1} value={form.maxReward} onChange={(e) => setForm({ ...form, maxReward: e.target.value })} required />
              </Field>
            </>
          ) : null}
          <Field label="일일 참여 횟수" hint="0이면 무제한">
            <Input type="number" min={0} max={1000} step={1} value={form.dailyLimit} onChange={(e) => setForm({ ...form, dailyLimit: e.target.value })} required />
          </Field>
          <Field label="일일 보상 한도 (Poke)" hint="0이면 무제한. 한도에 도달하면 보상이 지급되지 않습니다.">
            <Input type="number" min={0} step={1} value={form.dailyRewardLimit} onChange={(e) => setForm({ ...form, dailyRewardLimit: e.target.value })} required />
          </Field>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 sm:col-span-2">
            <Toggle checked={form.enabled} onChange={(v) => setForm({ ...form, enabled: v })} label="게임 활성화" description="끄면 /게임 목록에 표시되지 않습니다." />
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="게임 삭제"
        message={`"${deleteTarget?.name}" 게임을 삭제하시겠습니까? 기존 참여 기록과 통계는 보존됩니다.`}
        loading={deleting}
        onConfirm={confirmDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
