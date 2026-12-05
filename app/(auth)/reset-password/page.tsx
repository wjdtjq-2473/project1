import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { AuthHeading } from "@/components/auth/auth-heading";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { Alert } from "@/components/ui/alert";
import { getCurrentUser } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/env";

export const metadata: Metadata = { title: "새 비밀번호 설정" };

export default async function ResetPasswordPage() {
  await connection(); // always render per request (depends on the session)
  // Reached from the e-mail link (/auth/confirm creates a recovery session)
  // or from settings while signed in.
  const user = isSupabaseConfigured() ? await getCurrentUser() : null;
  if (!user) {
    return (
      <>
        <AuthHeading title="새 비밀번호 설정" />
        <div className="space-y-4">
          <Alert tone="error">재설정 링크가 만료되었거나 로그인이 필요합니다.</Alert>
          <Link href="/forgot-password" className="block text-center text-sm font-semibold text-brand-600 hover:underline">
            재설정 링크 다시 받기
          </Link>
        </div>
      </>
    );
  }
  return (
    <>
      <AuthHeading title="새 비밀번호 설정" description={`${user.email} 계정의 비밀번호를 변경합니다.`} />
      <ResetPasswordForm />
    </>
  );
}
