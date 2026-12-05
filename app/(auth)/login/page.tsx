import type { Metadata } from "next";
import { AuthHeading } from "@/components/auth/auth-heading";
import { LoginForm } from "@/components/auth/login-form";
import { safeRedirectPath } from "@/lib/routes";

export const metadata: Metadata = { title: "로그인" };

const NOTICES: Record<string, string> = {
  "link-invalid": "인증 링크가 만료되었거나 올바르지 않습니다. 다시 시도해 주세요.",
  "signed-out": "로그아웃되었습니다.",
};

export default async function LoginPage(props: PageProps<"/login">) {
  const sp = await props.searchParams;
  const next = typeof sp.next === "string" ? safeRedirectPath(sp.next) : undefined;
  const notice = typeof sp.error === "string" ? NOTICES[sp.error] : undefined;
  return (
    <>
      <AuthHeading title="StockPilot 로그인" description="재고 관리는 자동으로, 판매에 더 집중하세요." />
      <LoginForm next={next} notice={notice} />
    </>
  );
}
