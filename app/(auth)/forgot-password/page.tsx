import type { Metadata } from "next";
import { AuthHeading } from "@/components/auth/auth-heading";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";

export const metadata: Metadata = { title: "비밀번호 재설정" };

export default function ForgotPasswordPage() {
  return (
    <>
      <AuthHeading title="비밀번호 재설정" description="가입한 이메일로 재설정 링크를 보내 드립니다." />
      <ForgotPasswordForm />
    </>
  );
}
