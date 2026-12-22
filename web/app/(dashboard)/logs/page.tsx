'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Search } from 'lucide-react';
import { api, errorMessage } from '@/services/api';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  Input,
  JsonBlock,
  LoadingBlock,
  PageHeader,
  Pagination,
  Select,
} from '@/components/ui';
import { formatDate, formatNumber, signed } from '@/lib/format';
import { ADMIN_ACTION_OPTIONS, CATEGORY_LABELS, TRANSACTION_TYPE_OPTIONS, actionLabel } from '@/lib/labels';

interface LogItem {
  id: string;
  source: 'admin' | 'transaction';
  createdAt: string;
  action: string;
  category: string;
  actor: string;
  actorId: string | null;
  targetType: string;
  targetId: string;
  targetLabel: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
  sessionId: string | null;
  metadata?: Record<string, unknown>;
}

interface LogsResponse {
  items: LogItem[];
  total: number;
  page: number;
  totalPages: number;
  truncated: boolean;
}

export default function LogsPage() {
  const [items, setItems] = useState<LogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api<LogsResponse>('/api/logs', {
        query: { page, limit: 20, search, type, from, to },
      });
      setItems(res.items);
      setTotal(res.total);
      setTotalPages(res.totalPages);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [page, search, type, from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  const resetFilters = () => {
    setSearchInput('');
    setSearch('');
    setType('');
    setFrom('');
    setTo('');
    setPage(1);
  };

  return (
    <div>
      <PageHeader
        title="로그 관리"
        description="Poke 지급·차감, 채팅 보상, 주식, 상점, 게임, 도박, 관리자 설정 변경과 작업 기록을 검색합니다."
      />

      <div className="mb-4 flex items-start gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs leading-relaxed text-slate-500">
        <span>
          관리자 계정은 공용 계정이므로 로그의 <b>세션 식별자</b>는 로그인 세션을 구분하는 용도일 뿐, 실제 작업자를 특정하지 않습니다. 같은 세션
          안의 작업을 묶어 확인하는 데 사용하세요.
        </span>
      </div>

      <Card className="mb-5" bodyClassName="p-4">
        <form onSubmit={submitSearch} className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-6">
          <div className="lg:col-span-2">
            <label className="label-base">검색어</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="대상, 사유, 세션 ID, 사용자 ID"
                className="pl-9"
              />
            </div>
          </div>
          <div>
            <label className="label-base">작업 종류</label>
            <Select value={type} onChange={(e) => { setPage(1); setType(e.target.value); }}>
              <option value="">전체 작업</option>
              <optgroup label="경제 활동 (거래 내역)">
                {TRANSACTION_TYPE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="관리자 · 시스템">
                {ADMIN_ACTION_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </optgroup>
            </Select>
          </div>
          <div>
            <label className="label-base">시작 날짜</label>
            <Input type="date" value={from} onChange={(e) => { setPage(1); setFrom(e.target.value); }} />
          </div>
          <div>
            <label className="label-base">종료 날짜</label>
            <Input type="date" value={to} onChange={(e) => { setPage(1); setTo(e.target.value); }} />
          </div>
          <div className="flex items-end gap-2">
            <Button type="submit" className="flex-1">
              검색
            </Button>
            <Button type="button" variant="secondary" onClick={resetFilters}>
              초기화
            </Button>
          </div>
        </form>
      </Card>

      {error ? <ErrorBanner message={error} onRetry={load} /> : null}

      <Card bodyClassName="p-0">
        {loading ? (
          <LoadingBlock />
        ) : items.length === 0 ? (
          <div className="p-5">
            <EmptyState title="로그가 없습니다" description="검색 조건을 바꾸거나 기간을 넓혀 보세요." />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100">
              <thead className="bg-slate-50">
                <tr>
                  <th className="table-th">실행 시간</th>
                  <th className="table-th">구분</th>
                  <th className="table-th">작업 종류</th>
                  <th className="table-th">실행 대상</th>
                  <th className="table-th">사유</th>
                  <th className="table-th">세션</th>
                  <th className="table-th"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((log) => {
                  const isOpen = expanded === log.id;
                  return (
                    <FragmentRow
                      key={log.id}
                      log={log}
                      open={isOpen}
                      onToggle={() => setExpanded(isOpen ? null : log.id)}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="px-4 pb-4">
          <Pagination page={page} totalPages={totalPages} total={total} onChange={(p) => setPage(p)} />
        </div>
      </Card>
    </div>
  );
}

function FragmentRow({ log, open, onToggle }: { log: LogItem; open: boolean; onToggle: () => void }) {
  const isGain = log.source === 'transaction' && Number((log.after as any)?.amount ?? 0) >= 0;
  return (
    <>
      <tr className="hover:bg-slate-50/60">
        <td className="table-td whitespace-nowrap text-xs text-slate-500">{formatDate(log.createdAt)}</td>
        <td className="table-td whitespace-nowrap">
          <Badge tone={log.source === 'transaction' ? 'indigo' : log.category === 'auth' ? 'amber' : 'slate'}>
            {log.source === 'transaction' ? '경제 활동' : CATEGORY_LABELS[log.category] ?? log.category}
          </Badge>
        </td>
        <td className="table-td whitespace-nowrap">
          <p className="font-medium text-slate-800">{actionLabel(log.action)}</p>
          <p className="text-[11px] text-slate-400">{log.action}</p>
        </td>
        <td className="table-td whitespace-nowrap">
          <p className="text-slate-800">{log.targetLabel || '-'}</p>
          <p className="text-[11px] text-slate-400">{log.targetType} · {log.targetId}</p>
        </td>
        <td className="table-td max-w-xs">
          <p className="truncate text-slate-600" title={log.reason ?? ''}>
            {log.reason ?? '-'}
          </p>
          {log.source === 'transaction' ? (
            <p className={`text-xs font-semibold ${isGain ? 'text-emerald-600' : 'text-red-600'}`}>
              {signed(Number((log.after as any)?.amount ?? 0))} Poke
            </p>
          ) : log.action === 'admin_grant' || log.action === 'admin_deduct' ? (
            <p className="text-xs font-semibold text-slate-600">
              {formatNumber(Number((log.after as any)?.amount ?? 0))} Poke
            </p>
          ) : null}
        </td>
        <td className="table-td whitespace-nowrap text-xs text-slate-500">
          {log.sessionId ? <code title={log.sessionId}>{log.sessionId.slice(0, 10)}</code> : '-'}
        </td>
        <td className="table-td text-right">
          <Button size="sm" variant="ghost" onClick={onToggle}>
            {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            {open ? '닫기' : '상세'}
          </Button>
        </td>
      </tr>
      {open ? (
        <tr className="bg-slate-50/70">
          <td colSpan={7} className="px-4 py-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div>
                <p className="mb-1.5 text-xs font-semibold text-slate-700">변경 전 데이터</p>
                <JsonBlock value={log.before} />
              </div>
              <div>
                <p className="mb-1.5 text-xs font-semibold text-slate-700">변경 후 데이터</p>
                <JsonBlock value={log.after} />
              </div>
              {log.metadata && Object.keys(log.metadata).length > 0 ? (
                <div className="lg:col-span-2">
                  <p className="mb-1.5 text-xs font-semibold text-slate-700">상세 메타데이터</p>
                  <JsonBlock value={log.metadata} />
                </div>
              ) : null}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-500">
              <span>로그 ID: {log.id}</span>
              <span>실행자: {log.actor}{log.actorId ? ` (${log.actorId})` : ''}</span>
              <span>세션 식별자: {log.sessionId ?? '없음 (자동/봇 처리)'}</span>
              <span>원본: {log.source === 'transaction' ? 'Transactions' : 'AdminLogs'}</span>
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}

