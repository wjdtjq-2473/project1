import type { Metadata } from "next";
import { Check, Minus } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { getMyPlan, listPublicPlans } from "@/lib/data/account";
import { countProducts } from "@/lib/data/products";
import { formatKRW, formatNumber } from "@/lib/format";
import { formatProductLimit } from "@/lib/plans";

export const metadata: Metadata = { title: "구독 및 결제" };

const FEATURE_LABELS: [string, string][] = [
  ["coupang_sync", "쿠팡 상품·주문 불러오기"],
  ["auto_sync", "자동 동기화"],
  ["reorder_recommendations", "발주 추천"],
  ["csv_export", "발주 목록 CSV 내려받기"],
];

const STATUS_LABELS: Record<string, string> = {
  trialing: "결제 준비 중",
  active: "이용 중",
  past_due: "결제 확인 필요",
  canceled: "해지됨",
};

export default async function BillingPage() {
  const user = await requireUser("/billing");
  const [plan, plans, count] = await Promise.all([getMyPlan(user.id), listPublicPlans(), countProducts(user.id)]);

  return (
    <div>
      <PageHeader
        title="구독 및 결제"
        description={
          plan ? (
            <>
              현재 <strong className="text-navy-800">{plan.name}</strong> 요금제 ({STATUS_LABELS[plan.status] ?? plan.status}) · 상품 {formatNumber(count)} /{" "}
              {formatProductLimit(plan.max_products)} 사용 중
            </>
          ) : undefined
        }
      />
      <div className="mb-6">
        <Alert tone="info">
          온라인 결제 기능은 준비 중입니다. 결제가 열리기 전까지는 요금이 청구되지 않으며, 요금제 변경도 지원하지 않습니다. 두 요금제의 기능은 같고, 등록할 수 있는 상품 수만 다릅니다.
        </Alert>
      </div>
      <div className="grid max-w-3xl gap-4 md:grid-cols-2">
        {plans.map((p) => {
          const current = plan?.plan_id === p.id;
          return (
            <div key={p.id} className={`rounded-xl border bg-white p-5 ${current ? "border-brand-500 ring-2 ring-brand-500/20" : "border-navy-100"}`}>
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">{p.name}</h2>
                {current && <Badge tone="blue">현재 요금제</Badge>}
              </div>
              <p className="mt-2 text-2xl font-bold">
                {p.price_krw === 0 ? "무료" : formatKRW(p.price_krw)}
                {p.price_krw > 0 && <span className="text-sm font-medium text-navy-500"> / 월</span>}
              </p>
              <ul className="mt-4 space-y-2 text-sm">
                <li className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-emerald-600" aria-hidden />
                  {p.max_products === null ? "상품 무제한 등록" : `상품 최대 ${formatProductLimit(p.max_products)}`}
                </li>
                {FEATURE_LABELS.map(([key, label]) => (
                  <li key={key} className={`flex items-center gap-2 ${p.features[key] ? "" : "text-navy-200"}`}>
                    {p.features[key] ? (
                      <Check className="h-4 w-4 text-emerald-600" aria-hidden />
                    ) : (
                      <Minus className="h-4 w-4" aria-hidden />
                    )}
                    {label}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}
