'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { History, Pencil, Plus, Save, Trash2, TrendingUp } from 'lucide-react';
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
  Select,
  TextArea,
  Toggle,
} from '@/components/ui';
import ConfirmDialog from '@/components/ConfirmDialog';
import { useToast } from '@/components/Toast';
import { formatDate, formatNumber, formatShortDate } from '@/lib/format';
import { STOCK_TYPE_LABELS } from '@/lib/labels';

interface Stock {
  id: string;
  name: string;
  symbol: string;
  description: string;
  currentPrice: number;
  previousPrice: number;
  changeRate: number;
  priceType: string;
  volatility: number;
  minPrice: number;
  maxPrice: number;
  enabled: boolean;
  priceEnabled: boolean;
  lastPriceUpdatedAt: string | null;
  createdAt: string;
}

interface SystemSettings {
  stockPriceChangeEnabled: boolean;
  stockUpdateIntervalMinutes: number;
  lastStockUpdateAt: string | null;
}

interface StockForm {
  id?: string;
  name: string;
  symbol: string;
  description: string;
  currentPrice: string;
  priceType: string;
  volatility: string;
  minPrice: string;
  maxPrice: string;
  enabled: boolean;
  priceEnabled: boolean;
}

const EMPTY_FORM: StockForm = {
  name: '',
  symbol: '',
  description: '',
  currentPrice: '1000',
  priceType: 'normal',
  volatility: '5',
  minPrice: '500',
  maxPrice: '5000',
  enabled: true,
  priceEnabled: true,
};

export default function StocksPage() {
  const toast = useToast();
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [system, setSystem] = useState<SystemSettings | null>(null);
  const [savingSystem, setSavingSystem] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<StockForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Stock | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [historyStock, setHistoryStock] = useState<Stock | null>(null);
  const [historyRange, setHistoryRange] = useState<'24h' | '7d' | '30d' | 'all'>('7d');
  const [history, setHistory] = useState<Array<{ previousPrice: number; newPrice: number; changeRate: number; changedAt: string }>>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [stockRes, systemRes] = await Promise.all([
        api<{ items: Stock[] }>('/api/stocks'),
        api<SystemSettings>('/api/system-settings'),
      ]);
      setStocks(stockRes.items);
      setSystem(systemRes);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const loadHistory = useCallback(async (stock: Stock, range: typeof historyRange) => {
    setHistoryLoading(true);
    try {
      const res = await api<{ items: Array<{ previousPrice: number; newPrice: number; changeRate: number; changedAt: string }> }>(
        `/api/stocks/${stock.id}/history`,
        { query: { range } },
      );
      setHistory(res.items);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setHistoryLoading(false);
    }
  }, [toast]);

  const openHistory = (stock: Stock) => {
    setHistoryStock(stock);
    setHistory([]);
    void loadHistory(stock, historyRange);
  };

  const changeRange = (range: typeof historyRange) => {
    setHistoryRange(range);
    if (historyStock) void loadHistory(historyStock, range);
  };

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setFormOpen(true);
  };

  const openEdit = (stock: Stock) => {
    setForm({
      id: stock.id,
      name: stock.name,
      symbol: stock.symbol,
      description: stock.description,
      currentPrice: String(stock.currentPrice),
      priceType: stock.priceType,
      volatility: String(stock.volatility),
      minPrice: String(stock.minPrice),
      maxPrice: String(stock.maxPrice),
      enabled: stock.enabled,
      priceEnabled: stock.priceEnabled,
    });
    setFormOpen(true);
  };

  const submitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload: Record<string, unknown> = {
      name: form.name.trim(),
      description: form.description.trim(),
      priceType: form.priceType,
      volatility: Number(form.volatility),
      minPrice: Number(form.minPrice),
      maxPrice: Number(form.maxPrice),
      enabled: form.enabled,
      priceEnabled: form.priceEnabled,
    };
    if (!form.id) {
      payload.symbol = form.symbol.trim().toUpperCase();
      payload.currentPrice = Number(form.currentPrice);
    }
    if (!payload.name) {
      toast.error('종목명을 입력하세요.');
      return;
    }
    setSaving(true);
    try {
      if (form.id) {
        await api(`/api/stocks/${form.id}`, { method: 'PUT', body: payload });
        toast.success('종목이 수정되었습니다.');
      } else {
        await api('/api/stocks', { method: 'POST', body: payload });
        toast.success('종목이 추가되었습니다.');
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleField = async (stock: Stock, field: 'enabled' | 'priceEnabled') => {
    try {
      await api(`/api/stocks/${stock.id}`, { method: 'PUT', body: { [field]: !stock[field] } });
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/api/stocks/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success('종목이 삭제되었습니다.');
      setDeleteTarget(null);
      if (historyStock?.id === deleteTarget.id) setHistoryStock(null);
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const saveSystem = async () => {
    if (!system) return;
    setSavingSystem(true);
    try {
      const res = await api<SystemSettings>('/api/system-settings', {
        method: 'PUT',
        body: {
          stockPriceChangeEnabled: system.stockPriceChangeEnabled,
          stockUpdateIntervalMinutes: Number(system.stockUpdateIntervalMinutes),
        },
      });
      setSystem((prev) => ({ ...(prev as SystemSettings), ...res }));
      toast.success('가격 변동 설정이 저장되었습니다.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSavingSystem(false);
    }
  };

  const chartData = history.map((h) => ({
    time: formatShortDate(h.changedAt),
    price: h.newPrice,
  }));

  return (
    <div>
      <PageHeader
        title="주식 관리"
        description="가상 주식 종목과 가격 변동 규칙을 관리합니다. 실제 금융시장과 연결되지 않습니다."
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" /> 종목 추가
          </Button>
        }
      />

      {error ? <ErrorBanner message={error} onRetry={load} /> : null}

      {system ? (
        <Card
          className="mb-5"
          title="가격 변동 설정"
          description="자동 가격 변동 주기와 활성화 여부를 설정합니다. 변경 사항은 다음 주기부터 적용됩니다."
          actions={
            <Button size="sm" onClick={saveSystem} loading={savingSystem}>
              <Save className="h-3.5 w-3.5" /> 저장
            </Button>
          }
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 md:col-span-1">
              <Toggle
                checked={system.stockPriceChangeEnabled}
                onChange={(v) => setSystem({ ...system, stockPriceChangeEnabled: v })}
                label="자동 가격 변동 활성화"
                description="끄면 모든 종목의 가격이 고정됩니다."
              />
            </div>
            <Field label="가격 변동 주기 (분)" hint="1 ~ 1440분. 무료 서버 특성상 실제 반영은 최대 30초 늦어질 수 있습니다.">
              <Input
                type="number"
                min={1}
                max={1440}
                value={system.stockUpdateIntervalMinutes}
                onChange={(e) => setSystem({ ...system, stockUpdateIntervalMinutes: Number(e.target.value) })}
              />
            </Field>
            <div className="text-sm text-slate-600">
              <p className="label-base">마지막 가격 갱신</p>
              <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">{system.lastStockUpdateAt ? formatDate(system.lastStockUpdateAt) : '아직 없음'}</p>
            </div>
          </div>
        </Card>
      ) : null}

      {historyStock ? (
        <Card
          className="mb-5"
          title={`${historyStock.name} (${historyStock.symbol}) 가격 변동 기록`}
          description="가격이 갱신될 때마다 이전 가격과 새 가격을 기록합니다."
          actions={
            <>
              <div className="flex overflow-hidden rounded-lg border border-slate-300">
                {(['24h', '7d', '30d', 'all'] as const).map((r) => (
                  <button
                    key={r}
                    onClick={() => changeRange(r)}
                    className={`px-3 py-1.5 text-xs font-medium transition ${
                      historyRange === r ? 'bg-brand-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {r === '24h' ? '24시간' : r === '7d' ? '7일' : r === '30d' ? '30일' : '전체'}
                  </button>
                ))}
              </div>
              <Button size="sm" variant="secondary" onClick={() => setHistoryStock(null)}>
                닫기
              </Button>
            </>
          }
        >
          {historyLoading ? (
            <LoadingBlock />
          ) : chartData.length === 0 ? (
            <EmptyState title="가격 변동 기록이 없습니다" description="가격 변동 주기가 지나면 기록이 쌓입니다." />
          ) : (
            <>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="time" tick={{ fontSize: 11, fill: '#64748b' }} minTickGap={24} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v: number) => formatNumber(v)} width={70} domain={['auto', 'auto']} />
                    <Tooltip formatter={(value: number) => [`${formatNumber(value)} Poke`, '가격']} />
                    <Line type="monotone" dataKey="price" stroke="#4f46e5" strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-3 max-h-40 overflow-y-auto rounded-lg border border-slate-100">
                <table className="min-w-full divide-y divide-slate-100 text-xs">
                  <thead className="sticky top-0 bg-slate-50">
                    <tr>
                      <th className="table-th py-2">시간</th>
                      <th className="table-th py-2 text-right">이전 가격</th>
                      <th className="table-th py-2 text-right">새 가격</th>
                      <th className="table-th py-2 text-right">변동률</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {[...history].reverse().map((h, i) => (
                      <tr key={i}>
                        <td className="px-4 py-1.5 text-slate-500">{formatDate(h.changedAt)}</td>
                        <td className="px-4 py-1.5 text-right">{formatNumber(h.previousPrice)}</td>
                        <td className="px-4 py-1.5 text-right font-medium">{formatNumber(h.newPrice)}</td>
                        <td className={`px-4 py-1.5 text-right ${h.changeRate > 0 ? 'text-emerald-600' : h.changeRate < 0 ? 'text-red-600' : 'text-slate-500'}`}>
                          {h.changeRate > 0 ? '+' : ''}
                          {h.changeRate.toFixed(2)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      ) : null}

      <Card bodyClassName="p-0">
        {loading ? (
          <LoadingBlock />
        ) : stocks.length === 0 ? (
          <div className="p-5">
            <EmptyState title="등록된 종목이 없습니다" description="종목 추가 버튼으로 첫 종목을 등록하세요." />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100">
              <thead className="bg-slate-50">
                <tr>
                  <th className="table-th">종목</th>
                  <th className="table-th text-right">현재 가격</th>
                  <th className="table-th text-right">이전 가격</th>
                  <th className="table-th text-right">변동률</th>
                  <th className="table-th">유형</th>
                  <th className="table-th text-right">변동 범위</th>
                  <th className="table-th text-right">최소 ~ 최대</th>
                  <th className="table-th">거래</th>
                  <th className="table-th">가격 변동</th>
                  <th className="table-th"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stocks.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/60">
                    <td className="table-td">
                      <p className="font-semibold text-slate-900">{s.name}</p>
                      <p className="text-xs text-slate-400">{s.symbol}</p>
                    </td>
                    <td className="table-td text-right font-semibold">{formatNumber(s.currentPrice)}</td>
                    <td className="table-td text-right text-slate-500">{formatNumber(s.previousPrice)}</td>
                    <td className={`table-td text-right font-medium ${s.changeRate > 0 ? 'text-emerald-600' : s.changeRate < 0 ? 'text-red-600' : 'text-slate-500'}`}>
                      {s.changeRate > 0 ? '▲' : s.changeRate < 0 ? '▼' : ''} {s.changeRate > 0 ? '+' : ''}
                      {s.changeRate.toFixed(2)}%
                    </td>
                    <td className="table-td">{STOCK_TYPE_LABELS[s.priceType] ?? s.priceType}</td>
                    <td className="table-td text-right">±{s.volatility}%</td>
                    <td className="table-td text-right text-xs text-slate-500">
                      {formatNumber(s.minPrice)} ~ {formatNumber(s.maxPrice)}
                    </td>
                    <td className="table-td">
                      <button onClick={() => toggleField(s, 'enabled')} title="클릭하여 거래 활성/비활성 전환">
                        <Badge tone={s.enabled ? 'green' : 'slate'}>{s.enabled ? '판매 중' : '중지'}</Badge>
                      </button>
                    </td>
                    <td className="table-td">
                      <button onClick={() => toggleField(s, 'priceEnabled')} title="클릭하여 가격 변동 활성/비활성 전환">
                        <Badge tone={s.priceEnabled ? 'indigo' : 'slate'}>{s.priceEnabled ? '변동' : '고정'}</Badge>
                      </button>
                    </td>
                    <td className="table-td">
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="secondary" onClick={() => openHistory(s)} title="가격 변동 기록">
                          <History className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => openEdit(s)} title="수정">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="sm" variant="ghost" className="text-red-600 hover:bg-red-50" onClick={() => setDeleteTarget(s)} title="삭제">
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

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={form.id ? '종목 수정' : '종목 추가'}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={saving}>
              취소
            </Button>
            <Button type="submit" form="stock-form" loading={saving}>
              {form.id ? '수정 저장' : '종목 추가'}
            </Button>
          </>
        }
      >
        <form id="stock-form" onSubmit={submitForm} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="종목명">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={60} required />
          </Field>
          <Field label="종목 코드" hint={form.id ? '종목 코드는 변경할 수 없습니다.' : '영문 대문자와 숫자 2~12자'}>
            <Input
              value={form.symbol}
              onChange={(e) => setForm({ ...form, symbol: e.target.value.toUpperCase() })}
              disabled={Boolean(form.id)}
              maxLength={12}
              required={!form.id}
            />
          </Field>
          <Field label="종목 설명" className="sm:col-span-2">
            <TextArea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={500} />
          </Field>
          {!form.id ? (
            <Field label="현재 가격 (Poke)" hint="종목 추가 시 최초 가격입니다. 이후에는 시장 규칙에 따라 변동합니다.">
              <Input type="number" min={1} step={1} value={form.currentPrice} onChange={(e) => setForm({ ...form, currentPrice: e.target.value })} required />
            </Field>
          ) : null}
          <Field label="가격 변동 유형">
            <Select value={form.priceType} onChange={(e) => setForm({ ...form, priceType: e.target.value })}>
              <option value="up">상승형 (상승 확률이 더 높음)</option>
              <option value="down">하락형 (하락 확률이 더 높음)</option>
              <option value="normal">일반형 (상승·하락 균등)</option>
            </Select>
          </Field>
          <Field label="변동 범위 (%)" hint="한 번의 가격 갱신에서 최대 변동 폭">
            <Input type="number" min={0} max={100} step="0.1" value={form.volatility} onChange={(e) => setForm({ ...form, volatility: e.target.value })} required />
          </Field>
          <Field label="최소 가격 (Poke)">
            <Input type="number" min={1} step={1} value={form.minPrice} onChange={(e) => setForm({ ...form, minPrice: e.target.value })} required />
          </Field>
          <Field label="최대 가격 (Poke)">
            <Input type="number" min={1} step={1} value={form.maxPrice} onChange={(e) => setForm({ ...form, maxPrice: e.target.value })} required />
          </Field>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <Toggle checked={form.enabled} onChange={(v) => setForm({ ...form, enabled: v })} label="거래 활성화" description="이용자가 구매·판매할 수 있습니다." />
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <Toggle checked={form.priceEnabled} onChange={(v) => setForm({ ...form, priceEnabled: v })} label="가격 변동 활성화" description="자동 가격 갱신에 포함합니다." />
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="종목 삭제"
        message={`"${deleteTarget?.name} (${deleteTarget?.symbol})" 종목을 삭제하시겠습니까? 보유 중인 이용자가 있으면 삭제할 수 없습니다. 삭제한 종목의 가격 기록도 함께 삭제됩니다.`}
        loading={deleting}
        onConfirm={confirmDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
