import type { Metadata } from "next";
import { AuthHeading } from "@/components/auth/auth-heading";
import { SignupForm } from "@/components/auth/signup-form";

export const metadata: Metadata = { title: "회원가입" };

export default function SignupPage() {
  return (
    <>
      <AuthHeading title="StockPilot 시작하기" description="30일 동안 모든 기능을 무료로 써 보세요." />
      <ul className="mb-5 grid grid-cols-3 gap-2 text-center text-xs font-semibold text-navy-700" data-trial-points>
        <li className="rounded-lg bg-navy-50 px-2 py-2">30일 무료</li>
        <li className="rounded-lg bg-navy-50 px-2 py-2">카드 없이 시작</li>
        <li className="rounded-lg bg-navy-50 px-2 py-2">언제든 해지</li>
      </ul>
      <SignupForm />
      <p className="mt-4 text-xs text-navy-500">
        체험이 끝나기 7일 전에 알려 드려요. 그때 카드를 등록하고 동의하신 경우에만 결제되며, 아무것도 하지 않으면 결제되지 않습니다.
      </p>
    </>
  );
}
