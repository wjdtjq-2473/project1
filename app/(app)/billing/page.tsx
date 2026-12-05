import type { Metadata } from "next";
import { Check, Minus } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { getMyPlan, listPublicPlans } from "@/lib/data/account";
import { countProducts } from "@/lib/data/products";
import { formatKRW, formatNumber } from "@/lib/format";

export const metadata: Metadata = { title: "구독 및 결제" };

const FEATURE_LABELS: [string, string][] = [
  ["coupang_sync", "쿠팡 주문 자동 동기화"],
  ["reorder_recommendations", "발주 추천"],
  ["low_stock_alerts", "재고 부족 알림"],
  ["advanced_analytics", "고급 분석"],
];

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
              현재 <strong className="text-navy-800">{plan.name}</strong> 요금제 · 상품 {formatNumber(count)} / {formatNumber(plan.max_products)}개 사용 중
            </>
          ) : undefined
        }
      />
      <div className="mb-6">
        <Alert tone="info">
          온라인 결제 기능은 준비 중입니다. 결제가 열리기 전까지 요금제 변경은 지원하지 않습니다. 아래 기능 중 일부(쿠팡 동기화, 발주 추천, 알림)도 아직 개발 중입니다.
        </Alert>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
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
                  상품 최대 {formatNumber(p.max_products)}개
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
