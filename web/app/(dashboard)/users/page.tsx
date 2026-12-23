'use client';

import { useCallback, useEffect, useState } from 'react';
import { Search, UserCog } from 'lucide-react';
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
  Spinner,
  StatCard,
} from '@/components/ui';
import ConfirmDialog from '@/components/ConfirmDialog';
import { useToast } from '@/components/Toast';
import { formatDate, formatNumber, formatPoke, formatRelative, signed } from '@/lib/format';
import { TX_LABELS } from '@/lib/labels';

interface UserRow {
  discordId: string;
  username: string;
  displayName: string | null;
  avatarUrl: string;
  balance: number;
  stockValue: number;
  stockCost: number;
  totalAssets: number;
  holdingCount: number;
  totalEarned: number;
  totalSpent: number;
  lastActivityAt: string;
  createdAt: string;
}

interface Holdings {
  stockId: string;
  symbol: string;
  name: string;
  quantity: number;
  averagePrice: number;
  currentPrice: number;
  marketValue: number;
  profit: number;
  profitRate: number;
}

interface ShopItemOption {
  id: string;
  name: string;
  enabled: boolean;
}

interface UserDetail {
  user: UserRow & { lastChatRewardAt: string | null };
  holdings: Holdings[];
  inventory: Array<{ itemId: string; itemName: string; quantity: number; acquiredAt: string }>;
  purchases: Array<{ id: string; itemName: string; quantity: number; totalPrice: number; unitPrice: number; createdAt: string }>;
  gameHistory: Array<{ id: string; gameName: string; won: boolean; reward: number; createdAt: string }>;
  transactions: Array<{ id: string; type: string; amount: number; balanceAfter: number; reason: string | null; createdAt: string }>;
  lastTransactionAt: string | null;
}

export default function UsersPage() {
  const toast = useToast();
  const [rows, setRows] = useState<UserRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('assets');
  const [order, setOrder] = useState<'desc' | 'asc'>('desc');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<UserDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [adjustType, setAdjustType] = useState<'grant' | 'deduct'>('grant');
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjusting, setAdjusting] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<{ itemId: string; itemName: string; quantity: number } | null>(null);
  const [removing, setRemoving] = useState(false);
  const [shopItems, setShopItems] = useState<ShopItemOption[]>([]);
  const [itemQty, setItemQty] = useState<Record<string, string>>({});
  const [addItemId, setAddItemId] = useState('');
  const [addItemQty, setAddItemQty] = useState('1');

  const load = useCallback(async (targetPage = page) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api<{ items: UserRow[]; total: number; page: number; totalPages: number }>('/api/users', {
        query: { search, sort, order, page: targetPage, limit: 15 },
      });
      setRows(res.items);
      setTotal(res.total);
      setTotalPages(res.totalPages);
      setPage(res.page);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [page, search, sort, order]);

  useEffect(() => {
    void load(page);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, sort, order, page]);

  useEffect(() => {
    api<{ items: ShopItemOption[] }>('/api/shop-items')
      .then((res) => {
        setShopItems(res.items);
        setAddItemId(res.items.find((i) => i.enabled)?.id ?? res.items[0]?.id ?? '');
      })
      .catch(() => undefined);
  }, []);

  const loadDetail = useCallback(async (discordId: string) => {
    setDetailLoading(true);
    try {
      const res = await api<UserDetail>(`/api/users/${discordId}`);
      setDetail(res);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDetailLoading(false);
    }
  }, [toast]);

  const openDetail = (discordId: string) => {
    setDetailId(discordId);
    setDetail(null);
    setAdjustAmount('');
    setAdjustReason('');
    setAdjustType('grant');
    setItemQty({});
    setAddItemQty('1');
    void loadDetail(discordId);
  };

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  const submitAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailId) return;
    const amount = Number(adjustAmount);
    if (!Number.isInteger(amount) || amount <= 0) {
      toast.error('금액은 1 이상의 정수로 입력하세요.');
      return;
    }
    if (!adjustReason.trim()) {
      toast.error('사유를 입력하세요.');
      return;
    }
    setAdjusting(true);
    try {
      const res = await api<{ balance: number; amount: number; type: string }>(`/api/users/${detailId}/adjust`, {
        method: 'POST',
        body: { type: adjustType, amount, reason: adjustReason.trim() },
      });
      toast.success(
        `${res.type === 'grant' ? '지급' : '차감'} 완료: ${formatNumber(res.amount)} Poke (현재 잔액 ${formatNumber(res.balance)} Poke)`,
      );
      setAdjustAmount('');
      setAdjustReason('');
      await Promise.all([loadDetail(detailId), load(page)]);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setAdjusting(false);
    }
  };

  const adjustInventory = async (mode: 'add' | 'remove', itemId: string, itemName: string, quantity: number) => {
    if (!detailId) return;
    if (mode === 'remove') setRemoving(true);
    try {
      await api(`/api/users/${detailId}/inventory/adjust`, {
        method: 'POST',
        body: { itemId, mode, quantity },
      });
      toast.success(
        mode === 'add'
          ? `${itemName} ${quantity}개를 인벤토리에 추가했습니다.`
          : `${itemName} ${quantity}개를 인벤토리에서 뺐습니다.`,
      );
      setRemoveTarget(null);
      await Promise.all([loadDetail(detailId), load(page)]);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      if (mode === 'remove') setRemoving(false);
    }
  };

  const submitRowInventory = (mode: 'add' | 'remove', itemId: string, itemName: string) => {
    const quantity = Number(itemQty[itemId] ?? '1');
    if (!Number.isInteger(quantity) || quantity <= 0) {
      toast.error('수량은 1 이상의 정수로 입력하세요.');
      return;
    }
    if (mode === 'remove') {
      setRemoveTarget({ itemId, itemName, quantity });
      return;
    }
    void adjustInventory('add', itemId, itemName, quantity);
  };

  const submitAddInventory = () => {
    const item = shopItems.find((i) => i.id === addItemId);
    if (!item) {
      toast.error('추가할 상품을 선택하세요.');
      return;
    }
    const quantity = Number(addItemQty);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      toast.error('수량은 1 이상의 정수로 입력하세요.');
      return;
    }
    void adjustInventory('add', item.id, item.name, quantity);
  };

  return (
    <div>
      <PageHeader title="이용자 관리" description="서버 이용자의 Poke 잔액, 주식, 구매 및 거래 내역을 관리합니다." />

      <Card className="mb-5" bodyClassName="p-4">
        <form onSubmit={submitSearch} className="flex flex-col gap-3 md:flex-row md:items-end">
          <div className="flex-1">
            <label className="label-base">이용자 검색</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Discord 사용자명 또는 사용자 ID"
                className="pl-9"
              />
            </div>
          </div>
          <div className="w-full md:w-44">
            <label className="label-base">정렬 기준</label>
            <Select value={sort} onChange={(e) => { setPage(1); setSort(e.target.value); }}>
              <option value="assets">전체 자산</option>
              <option value="balance">Poke 잔액</option>
              <option value="recent">최근 활동</option>
              <option value="created">가입 시점</option>
              <option value="username">사용자명</option>
            </Select>
          </div>
          <div className="w-full md:w-32">
            <label className="label-base">정렬 방향</label>
            <Select value={order} onChange={(e) => { setPage(1); setOrder(e.target.value as 'desc' | 'asc'); }}>
              <option value="desc">내림차순</option>
              <option value="asc">오름차순</option>
            </Select>
          </div>
          <Button type="submit" className="md:mb-0.5">
            검색
          </Button>
        </form>
      </Card>

      {error ? <ErrorBanner message={error} onRetry={() => load(page)} /> : null}

      <Card bodyClassName="p-0">
        {loading ? (
          <LoadingBlock />
        ) : rows.length === 0 ? (
          <div className="p-5">
            <EmptyState title="이용자가 없습니다" description="검색 조건을 바꾸거나 Discord에서 봇을 사용하면 이용자가 등록됩니다." />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100">
              <thead className="bg-slate-50">
                <tr>
                  <th className="table-th">이용자</th>
                  <th className="table-th text-right">Poke 잔액</th>
                  <th className="table-th text-right">주식 평가액</th>
                  <th className="table-th text-right">전체 자산</th>
                  <th className="table-th text-right">보유 종목</th>
                  <th className="table-th">최근 활동</th>
                  <th className="table-th"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((u) => (
                  <tr key={u.discordId} className="hover:bg-slate-50/60">
                    <td className="table-td">
                      <div className="flex items-center gap-3">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={u.avatarUrl} alt="" className="h-9 w-9 rounded-full bg-slate-100" />
                        <div>
                          <p className="font-semibold text-slate-900">{u.displayName || u.username}</p>
                          <p className="text-xs text-slate-400">@{u.username} · {u.discordId}</p>
                        </div>
                      </div>
                    </td>
                    <td className="table-td text-right font-medium">{formatNumber(u.balance)}</td>
                    <td className="table-td text-right">{formatNumber(u.stockValue)}</td>
                    <td className="table-td text-right font-semibold text-brand-700">{formatNumber(u.totalAssets)}</td>
                    <td className="table-td text-right">{u.holdingCount}종목</td>
                    <td className="table-td whitespace-nowrap text-slate-500">{formatRelative(u.lastActivityAt)}</td>
                    <td className="table-td text-right">
                      <Button size="sm" variant="secondary" onClick={() => openDetail(u.discordId)}>
                        <UserCog className="h-3.5 w-3.5" /> 관리
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="px-4 pb-4">
          <Pagination page={page} totalPages={totalPages} total={total} onChange={(p) => setPage(p)} />
        </div>
      </Card>

      <Modal
        open={Boolean(detailId)}
        onClose={() => setDetailId(null)}
        title="이용자 상세 정보"
        size="xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => detailId && loadDetail(detailId)} disabled={detailLoading}>
              새로고침
            </Button>
            <Button variant="secondary" onClick={() => setDetailId(null)}>
              닫기
            </Button>
          </>
        }
      >
        {detailLoading && !detail ? (
          <LoadingBlock />
        ) : detail ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={detail.user.avatarUrl} alt="" className="h-16 w-16 rounded-full bg-slate-100" />
              <div>
                <p className="text-lg font-bold text-slate-900">{detail.user.displayName || detail.user.username}</p>
                <p className="text-sm text-slate-500">@{detail.user.username} · Discord ID: {detail.user.discordId}</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <Badge tone="indigo">전체 자산 {formatPoke(detail.user.totalAssets)}</Badge>
                  <Badge tone="slate">최근 활동 {formatRelative(detail.user.lastActivityAt)}</Badge>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard label="Poke 잔액" value={formatPoke(detail.user.balance)} icon={UserCog} tone="emerald" />
              <StatCard label="주식 평가액" value={formatPoke(detail.user.stockValue)} icon={UserCog} tone="indigo" />
              <StatCard label="누적 획득" value={formatPoke(detail.user.totalEarned)} icon={UserCog} tone="sky" />
              <StatCard label="누적 사용" value={formatPoke(detail.user.totalSpent)} icon={UserCog} tone="amber" />
            </div>

            <div className="card-base p-4">
              <h3 className="mb-1 text-sm font-semibold text-slate-900">Poke 지급 / 차감</h3>
              <p className="mb-3 text-xs text-slate-500">모든 지급과 차감은 사유와 함께 관리자 로그에 기록됩니다.</p>
              <form onSubmit={submitAdjust} className="grid grid-cols-1 gap-3 md:grid-cols-4">
                <Field label="작업">
                  <Select value={adjustType} onChange={(e) => setAdjustType(e.target.value as 'grant' | 'deduct')}>
                    <option value="grant">지급 (+)</option>
                    <option value="deduct">차감 (-)</option>
                  </Select>
                </Field>
                <Field label="금액 (Poke)">
                  <Input
                    type="number"
                    min={1}
                    step={1}
                    value={adjustAmount}
                    onChange={(e) => setAdjustAmount(e.target.value)}
                    placeholder="예: 1000"
                  />
                </Field>
                <Field label="사유" className="md:col-span-2">
                  <Input value={adjustReason} onChange={(e) => setAdjustReason(e.target.value)} placeholder="예: 이벤트 보상" maxLength={300} />
                </Field>
                <div className="md:col-span-4">
                  <Button type="submit" variant={adjustType === 'grant' ? 'primary' : 'danger'} loading={adjusting}>
                    {adjustType === 'grant' ? 'Poke 지급' : 'Poke 차감'}
                  </Button>
                </div>
              </form>
            </div>

            <Section title="보유 주식">
              {detail.holdings.length === 0 ? (
                <p className="text-sm text-slate-500">보유 중인 주식이 없습니다.</p>
              ) : (
                <Table
                  headers={['종목', '수량', '평균 단가', '현재 가격', '평가액', '평가 손익']}
                  rows={detail.holdings.map((h) => [
                    `${h.name} (${h.symbol})`,
                    `${formatNumber(h.quantity)}주`,
                    formatNumber(h.averagePrice),
                    formatNumber(h.currentPrice),
                    formatNumber(h.marketValue),
                    <span key="p" className={h.profit >= 0 ? 'text-emerald-600' : 'text-red-600'}>
                      {signed(h.profit)} ({h.profitRate >= 0 ? '+' : ''}
                      {h.profitRate}%)
                    </span>,
                  ])}
                />
              )}
            </Section>

            <Section title="인벤토리">
              <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="mb-2 text-xs font-medium text-slate-600">새 상품 추가</p>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <Field label="상품" className="flex-1">
                    <Select value={addItemId} onChange={(e) => setAddItemId(e.target.value)}>
                      {shopItems.length === 0 ? (
                        <option value="">등록된 상품이 없습니다</option>
                      ) : (
                        shopItems.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                            {item.enabled ? '' : ' (판매 중지)'}
                          </option>
                        ))
                      )}
                    </Select>
                  </Field>
                  <Field label="수량">
                    <Input
                      type="number"
                      min={1}
                      step={1}
                      value={addItemQty}
                      onChange={(e) => setAddItemQty(e.target.value)}
                      className="w-28"
                    />
                  </Field>
                  <Button variant="success" disabled={!addItemId || removing} onClick={submitAddInventory}>
                    추가 (+)
                  </Button>
                </div>
              </div>
              {detail.inventory.length === 0 ? (
                <p className="text-sm text-slate-500">보유 중인 상품이 없습니다.</p>
              ) : (
                <Table
                  headers={['상품명', '수량', '획득 시점', '수량 조절']}
                  rows={detail.inventory.map((i) => [
                    i.itemName,
                    `${i.quantity}개`,
                    formatDate(i.acquiredAt),
                    <div key="manage" className="flex items-center gap-1.5">
                      <Input
                        type="number"
                        min={1}
                        step={1}
                        value={itemQty[i.itemId] ?? '1'}
                        onChange={(e) => setItemQty((prev) => ({ ...prev, [i.itemId]: e.target.value }))}
                        className="w-20"
                      />
                      <Button
                        size="sm"
                        variant="success"
                        disabled={removing}
                        onClick={() => submitRowInventory('add', i.itemId, i.itemName)}
                      >
                        + 추가
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={removing}
                        onClick={() => submitRowInventory('remove', i.itemId, i.itemName)}
                      >
                        빼기
                      </Button>
                    </div>,
                  ])}
                />
              )}
            </Section>

            <Section title="구매 내역 (최근 20건)">
              {detail.purchases.length === 0 ? (
                <p className="text-sm text-slate-500">구매 내역이 없습니다.</p>
              ) : (
                <Table
                  headers={['시간', '상품', '수량', '결제 금액']}
                  rows={detail.purchases.map((p) => [
                    formatDate(p.createdAt),
                    p.itemName,
                    `${p.quantity}개`,
                    `${formatNumber(p.totalPrice)} Poke`,
                  ])}
                />
              )}
            </Section>

            <Section title="게임 기록 (최근 10건)">
              {detail.gameHistory.length === 0 ? (
                <p className="text-sm text-slate-500">게임 기록이 없습니다.</p>
              ) : (
                <Table
                  headers={['시간', '게임', '결과', '보상']}
                  rows={detail.gameHistory.map((g) => [
                    formatDate(g.createdAt),
                    g.gameName,
                    <Badge key="w" tone={g.won ? 'green' : 'slate'}>{g.won ? '성공' : '실패'}</Badge>,
                    `${formatNumber(g.reward)} Poke`,
                  ])}
                />
              )}
            </Section>

            <Section title="거래 내역 (최근 30건)">
              {detail.transactions.length === 0 ? (
                <p className="text-sm text-slate-500">거래 내역이 없습니다.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-100 text-sm">
                    <thead>
                      <tr>
                        <th className="table-th">시간</th>
                        <th className="table-th">종류</th>
                        <th className="table-th text-right">변동</th>
                        <th className="table-th text-right">변동 후 잔액</th>
                        <th className="table-th">사유</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {detail.transactions.map((t) => (
                        <tr key={t.id}>
                          <td className="table-td whitespace-nowrap text-xs text-slate-500">{formatDate(t.createdAt)}</td>
                          <td className="table-td whitespace-nowrap">{TX_LABELS[t.type] ?? t.type}</td>
                          <td className={`table-td whitespace-nowrap text-right font-medium ${t.amount >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                            {signed(t.amount)}
                          </td>
                          <td className="table-td whitespace-nowrap text-right">{formatNumber(t.balanceAfter)}</td>
                          <td className="table-td text-slate-500">{t.reason ?? '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Section>
          </div>
        ) : (
          <div className="flex items-center justify-center py-10">
            <Spinner />
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title="인벤토리 물품 빼기"
        message={
          removeTarget
            ? `"${removeTarget.itemName}" ${removeTarget.quantity}개를 이용자의 인벤토리에서 빼시겠습니까? 이 작업은 되돌릴 수 없습니다.`
            : ''
        }
        confirmLabel="빼기"
        loading={removing}
        onConfirm={() => {
          if (!removeTarget) return;
          void adjustInventory('remove', removeTarget.itemId, removeTarget.itemName, removeTarget.quantity);
        }}
        onClose={() => setRemoveTarget(null)}
      />
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="card-base p-4">
      <h3 className="mb-3 text-sm font-semibold text-slate-900">{title}</h3>
      {children}
    </div>
  );
}

function Table({ headers, rows }: { headers: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-slate-100 text-sm">
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h} className="table-th">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j} className="table-td whitespace-nowrap">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
