"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  BookOpen,
  Boxes,
  ClipboardList,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  PlugZap,
  Receipt,
  Settings,
  X,
} from "lucide-react";
import { Logo } from "@/components/logo";

type NavItem = { href: string; label: string; icon: typeof Package; soon?: boolean };

const NAV: NavItem[] = [
  { href: "/dashboard", label: "대시보드", icon: LayoutDashboard },
  { href: "/products", label: "상품 관리", icon: Package },
  { href: "/inventory", label: "재고 관리", icon: Boxes },
  { href: "/reorder", label: "발주 추천", icon: ClipboardList },
  { href: "/orders", label: "주문 내역", icon: Receipt },
  { href: "/integrations", label: "쿠팡 연동", icon: PlugZap },
  { href: "/settings", label: "설정", icon: Settings },
  { href: "/billing", label: "구독 및 결제", icon: CreditCard },
  { href: "/guide", label: "사용 가이드", icon: BookOpen },
];

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="주요 메뉴" className="space-y-0.5">
      {NAV.map(({ href, label, icon: Icon, soon }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] font-medium ${
              active ? "bg-brand-600 text-white" : "text-navy-100 hover:bg-navy-800 hover:text-white"
            }`}
          >
            <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
            <span className="flex-1">{label}</span>
            {soon && (
              <span className="rounded bg-navy-700 px-1.5 py-0.5 text-[11px] font-medium text-navy-200">준비 중</span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

function AccountBox({ email, signOut }: { email: string; signOut: () => Promise<void> }) {
  return (
    <div className="border-t border-navy-800 pt-4">
      <p className="truncate px-3 text-sm text-navy-200" title={email}>
        {email}
      </p>
      <form action={signOut} className="mt-2">
        <button
          type="submit"
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-navy-100 hover:bg-navy-800 hover:text-white"
        >
          <LogOut className="h-4 w-4" aria-hidden />
          로그아웃
        </button>
      </form>
    </div>
  );
}

export function AppShell({
  email,
  signOut,
  children,
  topBanner,
}: {
  email: string;
  signOut: () => Promise<void>;
  children: ReactNode;
  /** Shown above the page content on every page (e.g. the test-payment notice). */
  topBanner?: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="flex min-h-full flex-1">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-navy-900 px-3 py-5 lg:flex">
        <div className="mb-6 px-2">
          <Logo href="/dashboard" inverted />
        </div>
        <div className="flex-1 overflow-y-auto">
          <NavLinks />
        </div>
        <AccountBox email={email} signOut={signOut} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile top bar */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between bg-navy-900 px-4 lg:hidden">
          <Logo href="/dashboard" inverted />
          <div className="flex items-center gap-1">
            <form action={signOut}>
              <button type="submit" className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-sm font-medium text-navy-100 hover:bg-navy-800 hover:text-white">
                <LogOut className="h-4 w-4" aria-hidden />
                로그아웃
              </button>
            </form>
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="rounded-md p-2 text-white hover:bg-navy-800"
              aria-label="메뉴 열기"
              aria-expanded={open}
            >
              <Menu className="h-6 w-6" aria-hidden />
            </button>
          </div>
        </header>

        {open && (
          <div className="fixed inset-0 z-30 lg:hidden" role="dialog" aria-modal="true" aria-label="메뉴">
            <button className="absolute inset-0 bg-black/40" aria-label="메뉴 닫기" onClick={() => setOpen(false)} />
            <div className="absolute inset-y-0 left-0 flex w-72 max-w-[85%] flex-col bg-navy-900 px-3 py-5">
              <div className="mb-6 flex items-center justify-between px-2">
                <span onClick={() => setOpen(false)}>
                  <Logo href="/dashboard" inverted />
                </span>
                <button onClick={() => setOpen(false)} className="rounded-md p-1.5 text-white hover:bg-navy-800" aria-label="메뉴 닫기">
                  <X className="h-5 w-5" aria-hidden />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto">
                <NavLinks onNavigate={() => setOpen(false)} />
              </div>
              <AccountBox email={email} signOut={signOut} />
            </div>
          </div>
        )}

        {topBanner}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
