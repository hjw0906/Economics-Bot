'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  ArrowDownCircle,
  ArrowUpCircle,
  Coins,
  Gamepad2,
  RefreshCw,
  ShoppingBag,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { api, errorMessage } from '@/services/api';
import { Button, Card, ErrorBanner, LoadingBlock, PageHeader, StatCard, Badge } from '@/components/ui';
import { formatDate, formatNumber, formatPoke, signed } from '@/lib/format';
import { TX_LABELS } from '@/lib/labels';

interface Overview {
  summary: {
    totalUsers: number;
    totalIssued: number;
    circulatingSupply: number;
    todayIssued: number;
    todaySpent: number;
    totalStockTrades: number;
    totalShopPurchases: number;
    totalGamePlays: number;
  };
  dailySeries: Array<{ date: string; issued: number; spent: number; net: number; activityCount: number; circulating: number }>;
  recentActivities: Array<{
    id: string;
    userId: string;
    username: string;
    type: string;
    amount: number;
    balanceAfter: number;
    reason: string | null;
    createdAt: string;
  }>;
}

export default function DashboardPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api<Overview>('/api/dashboard/overview', { query: { days: 30 } });
      setData(res);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div>
      <PageHeader
        title="대시보드"
        description="Poke 경제의 전체 현황과 최근 활동을 확인합니다."
        actions={
          <Button variant="secondary" size="sm" onClick={load} loading={loading}>
            <RefreshCw className="h-3.5 w-3.5" /> 새로고침
          </Button>
        }
      />

      {error ? <ErrorBanner message={error} onRetry={load} /> : null}
      {loading && !data ? <LoadingBlock /> : null}

      {data ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="전체 이용자 수" value={`${formatNumber(data.summary.totalUsers)}명`} icon={Users} tone="indigo" />
            <StatCard label="전체 Poke 발행량" value={formatPoke(data.summary.totalIssued)} sub="누적 지급된 Poke" icon={Coins} tone="violet" />
            <StatCard label="현재 Poke 유통량" value={formatPoke(data.summary.circulatingSupply)} sub="이용자 잔액 합계" icon={Wallet} tone="emerald" />
            <StatCard label="오늘 지급된 Poke" value={formatPoke(data.summary.todayIssued)} sub="한국 시간 자정 기준" icon={ArrowUpCircle} tone="sky" />
            <StatCard label="오늘 사용된 Poke" value={formatPoke(data.summary.todaySpent)} sub="한국 시간 자정 기준" icon={ArrowDownCircle} tone="amber" />
            <StatCard label="전체 주식 거래 횟수" value={`${formatNumber(data.summary.totalStockTrades)}회`} icon={TrendingUp} tone="rose" />
            <StatCard label="상점 구매 횟수" value={`${formatNumber(data.summary.totalShopPurchases)}회`} icon={ShoppingBag} tone="emerald" />
            <StatCard label="게임 참여 횟수" value={`${formatNumber(data.summary.totalGamePlays)}회`} icon={Gamepad2} tone="slate" />
          </div>

          <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-2">
            <Card title="일별 Poke 유통량 추이" description="최근 30일, 한국 시간 기준 일별 마감 유통량">
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.dailySeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="circGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#6366f1" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v: string) => v.slice(5)} minTickGap={20} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v: number) => formatNumber(v)} width={70} />
                    <Tooltip
                      formatter={(value: number) => [formatPoke(value), '유통량']}
                      labelFormatter={(label: string) => `날짜: ${label}`}
                    />
                    <Area type="monotone" dataKey="circulating" stroke="#4f46e5" strokeWidth={2} fill="url(#circGradient)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card title="일별 Poke 지급 · 사용" description="최근 30일 일별 경제 활동량">
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.dailySeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v: string) => v.slice(5)} minTickGap={20} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v: number) => formatNumber(v)} width={70} />
                    <Tooltip
                      formatter={(value: number, name: string) => [formatPoke(value), name === 'issued' ? '지급' : '사용']}
                      labelFormatter={(label: string) => `날짜: ${label}`}
                    />
                    <Legend formatter={(value: string) => (value === 'issued' ? '지급된 Poke' : '사용된 Poke')} />
                    <Bar dataKey="issued" fill="#22c55e" radius={[4, 4, 0, 0]} maxBarSize={18} />
                    <Bar dataKey="spent" fill="#f59e0b" radius={[4, 4, 0, 0]} maxBarSize={18} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          <Card
            className="mt-5"
            title="최근 경제 활동"
            description="가장 최근에 발생한 거래 내역입니다."
            actions={<Badge tone="indigo"><Activity className="mr-1 h-3 w-3" /> 실시간 기록</Badge>}
            bodyClassName="p-0"
          >
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-100">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="table-th">시간</th>
                    <th className="table-th">이용자</th>
                    <th className="table-th">활동</th>
                    <th className="table-th text-right">변동</th>
                    <th className="table-th text-right">변동 후 잔액</th>
                    <th className="table-th">사유</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.recentActivities.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-sm text-slate-500">
                        아직 경제 활동 내역이 없습니다.
                      </td>
                    </tr>
                  ) : (
                    data.recentActivities.map((a) => (
                      <tr key={a.id} className="hover:bg-slate-50/60">
                        <td className="table-td whitespace-nowrap text-slate-500">{formatDate(a.createdAt)}</td>
                        <td className="table-td whitespace-nowrap font-medium text-slate-800">{a.username}</td>
                        <td className="table-td whitespace-nowrap">
                          <Badge tone={a.amount >= 0 ? 'green' : 'amber'}>{TX_LABELS[a.type] ?? a.type}</Badge>
                        </td>
                        <td className={`table-td whitespace-nowrap text-right font-semibold ${a.amount >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                          {signed(a.amount)} Poke
                        </td>
                        <td className="table-td whitespace-nowrap text-right">{formatNumber(a.balanceAfter)} Poke</td>
                        <td className="table-td text-slate-500">{a.reason ?? '-'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      ) : null}
    </div>
  );
}
