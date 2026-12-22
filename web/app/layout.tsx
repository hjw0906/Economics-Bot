import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Poke Economy Admin',
  description: 'Poke 경제 시스템 통합 관리자 대시보드',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body className="min-h-screen bg-slate-50 text-slate-900">{children}</body>
    </html>
  );
}
