'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BarChart3,
  ChevronRight,
  Dices,
  Gamepad2,
  LayoutDashboard,
  LogOut,
  Menu,
  ReceiptText,
  Settings,
  ShoppingBag,
  Sparkles,
  Store,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { api, errorMessage, setCsrfToken } from '@/services/api';
import { ToastProvider } from '@/components/Toast';
import { Spinner } from '@/components/ui';

const NAV = [
  { href: '/dashboard', label: '대시보드', icon: LayoutDashboard },
  { href: '/users', label: '이용자 관리', icon: Users },
  { href: '/chat-reward', label: '채팅 보상', icon: Sparkles },
  { href: '/stocks', label: '주식 관리', icon: TrendingUp },
  { href: '/shop', label: '상점 관리', icon: Store },
  { href: '/games', label: '게임 관리', icon: Gamepad2 },
  { href: '/gambling', label: '도박 관리', icon: Dices },
  { href: '/logs', label: '로그 관리', icon: ReceiptText },
  { href: '/settings', label: '설정 · 백업', icon: Settings },
];

interface AdminMe {
  username: string;
  sessionId: string;
  expiresAt: string;
}

export default function DashboardShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [admin, setAdmin] = useState<AdminMe | null>(null);
  const [loading, setLoading] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const loadMe = useCallback(async () => {
    try {
      const me = await api<AdminMe & { csrfToken: string }>('/api/auth/me', { skipAuthRedirect: true });
      setCsrfToken(me.csrfToken);
      setAdmin({ username: me.username, sessionId: me.sessionId, expiresAt: me.expiresAt });
    } catch {
      setCsrfToken(null);
      setAdmin(null);
      router.replace('/');
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void loadMe();
  }, [loadMe]);

  useEffect(() => {
    setSidebarOpen(false);
  }, [pathname]);

  const logout = async () => {
    setLoggingOut(true);
    try {
      await api('/api/auth/logout', { method: 'POST', skipAuthRedirect: true });
    } catch (err) {
      console.warn(errorMessage(err));
    } finally {
      setCsrfToken(null);
      router.replace('/');
    }
  };

  const active = NAV.find((n) => pathname === n.href || pathname.startsWith(`${n.href}/`)) ?? NAV[0];

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center gap-2 text-sm text-slate-500">
        <Spinner /> 세션을 확인하는 중...
      </div>
    );
  }
  if (!admin) return null;

  const sidebar = (
    <aside className="flex h-full w-64 flex-col bg-slate-900 text-slate-300">
      <div className="flex items-center gap-3 px-5 py-5">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-400 to-brand-600 text-sm font-black text-white shadow">
          P
        </div>
        <div>
          <p className="text-sm font-bold text-white">Poke Economy</p>
          <p className="text-[11px] text-slate-400">통합 관리자 대시보드</p>
        </div>
        <button className="ml-auto rounded-lg p-1 text-slate-400 hover:bg-slate-800 lg:hidden" onClick={() => setSidebarOpen(false)} aria-label="메뉴 닫기">
          <X className="h-5 w-5" />
        </button>
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
        {NAV.map((item) => {
          const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                isActive ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Icon className="h-[18px] w-[18px]" />
              {item.label}
              {isActive ? <ChevronRight className="ml-auto h-4 w-4 opacity-70" /> : null}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-slate-800 px-4 py-4 text-[11px] leading-relaxed text-slate-500">
        <p>화폐 단위: <span className="font-semibold text-slate-300">Poke</span> (고정)</p>
        <p>단일 Discord 서버 전용</p>
      </div>
    </aside>
  );

  return (
    <ToastProvider>
      <div className="flex min-h-screen">
        <div className="hidden lg:fixed lg:inset-y-0 lg:z-30 lg:flex lg:w-64">{sidebar}</div>
        {sidebarOpen ? (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <div className="fixed inset-0 bg-slate-900/50" onClick={() => setSidebarOpen(false)} />
            <div className="relative z-50 h-full">{sidebar}</div>
          </div>
        ) : null}

        <div className="flex min-h-screen min-w-0 flex-1 flex-col overflow-x-hidden lg:pl-64">
          <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-6">
            <button className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setSidebarOpen(true)} aria-label="메뉴 열기">
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm">
              <BarChart3 className="hidden h-4 w-4 text-brand-500 sm:block" />
              <span className="font-semibold text-slate-800">{active.label}</span>
            </div>
            <div className="ml-auto flex items-center gap-2 sm:gap-3">
              <div className="hidden text-right sm:block">
                <p className="text-xs font-semibold text-slate-700">{admin.username}</p>
                <p className="text-[11px] text-slate-400" title="현재 로그인 세션 식별자">
                  세션 {admin.sessionId.slice(0, 8)}
                </p>
              </div>
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
                {admin.username.slice(0, 2).toUpperCase()}
              </div>
              <button
                onClick={logout}
                disabled={loggingOut}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">로그아웃</span>
              </button>
            </div>
          </header>
          <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-7xl">{children}</div>
          </main>
        </div>
      </div>
    </ToastProvider>
  );
}
