import Link from "next/link";
import { Logo } from "@/components/logo";

// Minimal home page: the promise in three lines, the trial terms, the guide.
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
        <ul className="mt-8 grid max-w-3xl gap-3 sm:grid-cols-3">
          <li className="rounded-xl bg-white/5 p-4">
            <p className="font-semibold">5분이면 결과가 보여요</p>
            <p className="mt-1 text-sm text-navy-200">쿠팡을 연결하고 지금 재고만 적으면 &lsquo;품절 위험 상품 N개&rsquo;가 바로 나와요.</p>
          </li>
          <li className="rounded-xl bg-white/5 p-4">
            <p className="font-semibold">손해를 금액으로</p>
            <p className="mt-1 text-sm text-navy-200">&ldquo;이 상품, 품절로 약 OO원을 놓칠 수 있어요&rdquo;처럼 돈으로 알려 드려요.</p>
          </li>
          <li className="rounded-xl bg-white/5 p-4">
            <p className="font-semibold">부담 없이 시작</p>
            <p className="mt-1 text-sm text-navy-200">30일 무료 · 카드 없이 시작 · 버튼 한 번으로 언제든 해지.</p>
          </li>
        </ul>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/signup" className="rounded-lg bg-brand-600 px-5 py-3 font-semibold hover:bg-brand-500">
            30일 무료로 시작하기
          </Link>
          <Link href="/guide" className="rounded-lg border border-white/20 px-5 py-3 font-semibold text-navy-100 hover:bg-white/5">
            사용 가이드 보기
          </Link>
        </div>
        <p className="mt-3 text-sm text-navy-200/80">
          현재 베타입니다. 실제 쿠팡 계정 연동은 검증 중이며, 결제는 테스트 모드로만 동작합니다(실제 청구 없음).
        </p>
      </main>
    </div>
  );
}
