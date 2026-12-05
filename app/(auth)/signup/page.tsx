import type { Metadata } from "next";
import { AuthHeading } from "@/components/auth/auth-heading";
import { SignupForm } from "@/components/auth/signup-form";

export const metadata: Metadata = { title: "회원가입" };

export default function SignupPage() {
  return (
    <>
      <AuthHeading title="StockPilot 시작하기" description="무료 플랜으로 상품 10개까지 바로 관리해 보세요." />
      <SignupForm />
    </>
  );
}
