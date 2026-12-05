import Link from "next/link";
import { Logo } from "@/components/logo";

// Minimal home page. The full landing page (features, pricing, guide,
// contact) is built in PHASE 8.
export default function Home() {
  return (
    <div className="flex flex-1 flex-col bg-navy-900 text-white">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-5">
        <Logo inverted />
        <nav className="flex items-center gap-2">
          <Link href="/login" className="rounded-lg px-3 py-2 text-sm font-medium text-navy-100 hover:text-white">
            로그인
          </Link>
          <Link href="/signup" className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold hover:bg-brand-500">
            무료로 시작하기
          </Link>
        </nav>
      </header>
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 py-16">
        <p className="mb-3 text-sm font-semibold text-brand-500">쿠팡 판매자를 위한 재고 관리</p>
        <h1 className="max-w-2xl text-3xl font-bold leading-tight sm:text-5xl">
          재고 관리는 자동으로,
          <br />
          판매에 더 집중하세요.
        </h1>
        <p className="mt-5 max-w-xl text-navy-200">
          상품별 재고와 판매량을 한곳에서 확인하고, 언제 얼마나 발주해야 할지 추천받으세요.
        </p>
        <p className="mt-3 text-sm text-navy-200/80">
          현재 베타 개발 중입니다. 쿠팡 실제 계정 연동은 아직 제공되지 않으며 테스트 데이터로 체험할 수 있습니다.
        </p>
      </main>
    </div>
  );
}
