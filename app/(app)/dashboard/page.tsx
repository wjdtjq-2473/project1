import type { Metadata } from "next";
import { Alert } from "@/components/ui/alert";
import { requireUser } from "@/lib/auth/session";
import { getMyPlan, getMyProfile } from "@/lib/data/account";

export const metadata: Metadata = { title: "대시보드" };

export default async function DashboardPage(props: PageProps<"/dashboard">) {
  const user = await requireUser("/dashboard");
  const [profile, plan, sp] = await Promise.all([getMyProfile(user.id), getMyPlan(user.id), props.searchParams]);

  return (
    <div className="space-y-6">
      {sp.notice === "password-updated" && <Alert tone="success">비밀번호가 변경되었습니다.</Alert>}
      <div>
        <h1 className="text-2xl font-bold">
          {profile?.business_name ? `${profile.business_name}님, 안녕하세요` : "안녕하세요"}
        </h1>
        <p className="mt-1 text-sm text-navy-500">
          현재 요금제: <span className="font-semibold text-navy-800">{plan?.name ?? "-"}</span>
          {plan && ` · 상품 최대 ${plan.max_products.toLocaleString("ko-KR")}개`}
        </p>
      </div>
      <div className="rounded-xl border border-dashed border-navy-200 bg-white p-8 text-center text-navy-500">
        <p className="font-medium text-navy-700">대시보드는 준비 중입니다.</p>
        <p className="mt-1 text-sm">상품·재고 요약과 발주 추천은 다음 개발 단계에서 제공됩니다.</p>
      </div>
    </div>
  );
}
