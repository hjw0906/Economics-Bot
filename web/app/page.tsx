'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Lock, LogIn, ShieldCheck, User } from 'lucide-react';
import { api, errorMessage, setCsrfToken } from '@/services/api';

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const me = await api<{ csrfToken: string }>('/api/auth/me', { skipAuthRedirect: true });
        if (active) {
          setCsrfToken(me.csrfToken);
          router.replace('/dashboard/');
        }
      } catch {
        // Not logged in: stay on the login page.
        if (active) setChecking(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [router]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!username.trim() || !password) {
      setError('아이디와 비밀번호를 모두 입력하세요.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api<{ csrfToken: string }>('/api/auth/login', {
        method: 'POST',
        body: { username: username.trim(), password },
        skipAuthRedirect: true,
      });
      setCsrfToken(res.csrfToken);
      router.replace('/dashboard/');
    } catch (err) {
      setError(errorMessage(err));
      setPassword('');
    } finally {
      setSubmitting(false);
    }
  };

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">세션을 확인하는 중...</div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4 sm:p-6">
      <div className="grid w-full max-w-4xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl md:grid-cols-2">
        <div className="relative hidden flex-col justify-between bg-gradient-to-br from-slate-900 via-slate-900 to-brand-900 p-8 text-white md:flex">
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-brand-400 to-brand-600 text-base font-black shadow">
                P
              </div>
              <div>
                <p className="text-base font-bold">Poke Economy</p>
                <p className="text-xs text-slate-300">Discord 서버 경제 시스템</p>
              </div>
            </div>
            <h1 className="mt-10 text-2xl font-bold leading-snug">
              Poke 경제를 한 곳에서
              <br />
              관리하고 통제하세요
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-300">
              채팅 보상, 주식 시장, 상점, 미니 게임, 도박 설정과 로그를 웹 대시보드에서 실시간으로 관리할 수 있습니다.
            </p>
            <ul className="mt-8 space-y-3 text-sm text-slate-200">
              <li className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-brand-300" /> 모든 관리자 API 서버 측 인증 검증
              </li>
              <li className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-brand-300" /> MongoDB 트랜잭션 기반 잔액 정합성 보장
              </li>
              <li className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-brand-300" /> 공용 관리자 계정 · 독립 세션 관리
              </li>
            </ul>
          </div>
          <p className="text-[11px] text-slate-400">가상의 게임 경제 전용입니다. 실제 금전 결제 기능은 없습니다.</p>
        </div>

        <div className="p-6 sm:p-10">
          <div className="mb-8 md:hidden">
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-400 to-brand-600 text-sm font-black text-white">
                P
              </div>
              <p className="text-base font-bold text-slate-900">Poke Economy Admin</p>
            </div>
          </div>
          <h2 className="text-xl font-bold text-slate-900">관리자 로그인</h2>
          <p className="mt-1 text-sm text-slate-500">공용 관리자 계정으로 로그인하세요.</p>

          <form onSubmit={onSubmit} className="mt-7 space-y-4" noValidate>
            <div>
              <label className="label-base" htmlFor="username">
                아이디
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="input-base pl-9"
                  placeholder="관리자 아이디"
                  disabled={submitting}
                />
              </div>
            </div>
            <div>
              <label className="label-base" htmlFor="password">
                비밀번호
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input-base pl-9 pr-10"
                  placeholder="비밀번호"
                  disabled={submitting}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                  aria-label={showPassword ? '비밀번호 숨기기' : '비밀번호 표시'}
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error ? (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">
                {error}
              </div>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-200 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (
                '로그인 중...'
              ) : (
                <>
                  <LogIn className="h-4 w-4" /> 로그인
                </>
              )}
            </button>
          </form>

          <p className="mt-6 text-xs leading-relaxed text-slate-500">
            관리자 계정은 시스템 전체에 하나만 존재하며, 여러 명이 동시에 로그인할 수 있습니다. 로그인 실패가 반복되면 일시적으로
            제한됩니다.
          </p>
        </div>
      </div>
    </div>
  );
}
