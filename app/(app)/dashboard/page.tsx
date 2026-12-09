import type { Metadata } from "next";
import Link from "next/link";
import { Boxes, ClipboardList, Package, PackageX } from "lucide-react";
import type { ReactNode } from "react";
import { MovementList } from "@/components/products/movement-list";
import { StockBadge } from "@/components/products/stock-badge";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button-link";
import { Card } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/session";
import { getMyPlan, getMyProfile } from "@/lib/data/account";
import { OnboardingChecklist, type OnboardingStep } from "@/components/dashboard/onboarding-checklist";
import { RiskCard } from "@/components/dashboard/risk-card";
import { SpikeCard } from "@/components/dashboard/spike-card";
import { SalesChart } from "@/components/dashboard/sales-chart";
import { ForecastBadge } from "@/components/inventory/forecast-badge";
import { KeyExpiryAlert } from "@/components/integrations/key-expiry";
import { getForecasts } from "@/lib/data/inventory";
import { countCoupangItems, getMyIntegration } from "@/lib/data/integrations";
import { getDailySales, getSalesHistoryStart } from "@/lib/data/orders";
import { getCoupangMode } from "@/lib/env.server";
import { lossOf } from "@/lib/reorder/build";
import { getDashboardSummary, listStockMovements } from "@/lib/data/products";
import { formatDateTime, formatNumber } from "@/lib/format";
import { INTEGRATION_STATUS } from "@/lib/integrations/types";
import { formatProductLimit } from "@/lib/plans";
import { firstValues } from "@/lib/search-params";

export const metadata: Metadata = { title: "대시보드" };

function StatCard({ label, value, icon, tone = "navy", hint }: { label: string; value: ReactNode; icon: ReactNode; tone?: "navy" | "red" | "amber"; hint?: string }) {
  const toneCls = { navy: "bg-navy-50 text-navy-700", red: "bg-red-50 text-red-600", amber: "bg-amber-50 text-amber-700" }[tone];
  return (
    <div className="rounded-xl border border-navy-100 bg-white p-4 sm:p-5">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-navy-500">{label}</p>
        <span className={`rounded-lg p-2 ${toneCls}`}>{icon}</span>
      </div>
      <p className="mt-2 text-2xl font-bold tabular-nums text-navy-900">{value}</p>
      {hint && <p className="mt-1 text-xs text-navy-500">{hint}</p>}
    </div>
  );
}

function Pending({ children }: { children: ReactNode }) {
  return <p className="rounded-lg bg-navy-50 px-4 py-6 text-center text-sm text-navy-500">{children}</p>;
}

export default async function DashboardPage(props: PageProps<"/dashboard">) {
  const user = await requireUser("/dashboard");
  const [profile, plan, summary, movements, integration, dailySales, sp, itemCounts, historyStart] = await Promise.all([
    getMyProfile(user.id),
    getMyPlan(user.id),
    getDashboardSummary(user.id),
    listStockMovements(user.id, { limit: 8 }),
    getMyIntegration(user.id),
    getDailySales(30),
    props.searchParams.then(firstValues),
    countCoupangItems(user.id, getCoupangMode()),
    getSalesHistoryStart(user.id),
  ]);
  const forecasts = await getForecasts(user.id, summary.activeProducts);
  const hasSalesData = [...forecasts.values()].some((f) => f.sales30d !== null);
  const needsOrder = summary.activeProducts
    .map((p) => ({ product: p, forecast: forecasts.get(p.id)! }))
    .filter(({ forecast }) => forecast.status === "reorder" || forecast.status === "stockout")
    .sort((a, b) => (b.forecast.recommendedQty ?? 0) - (a.forecast.recommendedQty ?? 0));
  // PHASE 9: biggest jump first ("barely sold before" counts as the biggest).
  const spiking = summary.activeProducts
    .flatMap((p) => {
      const spike = forecasts.get(p.id)?.spike;
      return spike ? [{ product: p, spike }] : [];
    })
    .sort((a, b) => (b.spike.ratio ?? Infinity) - (a.spike.ratio ?? Infinity));
  const hasAnySales = dailySales.some((d) => d.units > 0);
  const coupangStatus = INTEGRATION_STATUS[integration?.status ?? "disconnected"];

  // Money at stake: what may not be sold before a new order arrives.
  let lostRevenue = 0;
  let missingPrice = 0;
  for (const { product, forecast } of needsOrder) {
    const loss = lossOf(product, forecast);
    if (!loss || loss.lostUnits === 0) continue;
    if (loss.lostRevenue !== null) lostRevenue += loss.lostRevenue;
    else missingPrice += 1;
  }

  const connectedOnce = Boolean(integration && integration.status !== "disconnected");
  const imported = itemCounts.total > 0 && historyStart !== null;
  const linkedSome = itemCounts.total > itemCounts.unlinked;
  const steps: OnboardingStep[] = [
    { key: "connect", title: "쿠팡 연결", detail: "쿠팡 WING의 API 키를 넣어요.", href: "/integrations", cta: "연결하러 가기", done: connectedOnce },
    { key: "import", title: "상품·주문 불러오기", detail: "연결하면 자동으로 불러와요.", href: "/integrations", cta: "불러오기", done: imported },
    { key: "create", title: "상품 만들기", detail: "옵션마다 지금 재고만 적어요.", href: "/integrations/bulk", cta: "한 번에 만들기", done: linkedSome },
    { key: "result", title: "품절 위험 보기", detail: "무엇을 얼마나 주문할지 알려 드려요.", href: "/reorder", cta: "발주 추천 보기", done: connectedOnce && imported && linkedSome },
  ];
  const showChecklist = steps.some((x) => !x.done);

  return (
    <div className="space-y-6">
      {sp.notice === "password-updated" && <Alert tone="success">비밀번호가 변경되었습니다.</Alert>}
      {sp.notice === "welcome" && (
        <Alert tone="success">
          가입을 환영합니다! 오늘부터 30일 동안 무료로 모든 기능을 쓸 수 있어요. 카드는 지금 등록하지 않아도 됩니다. 체험이 끝나기 7일 전에 알려 드리고, 그때 카드를 등록하고 동의하셔야만 결제됩니다.
        </Alert>
      )}
      {sp.notice === "trial_started" && (
        <Alert tone="success">카드를 등록했습니다. 오늘부터 30일 무료 체험이 시작됩니다. 체험 종료 7일 전에 안내해 드리며, 동의하지 않으면 결제되지 않습니다.</Alert>
      )}
      {sp.notice === "bulk_created" && /^\d{1,3}$/.test(sp.made ?? "") && (
        <Alert tone="success">
          상품 {sp.made}개를 만들고 쿠팡 옵션과 연결했습니다.
          {/^[1-9]\d{0,2}$/.test(sp.skipped ?? "") && ` (${sp.skipped}개는 이미 연결되었거나 같은 SKU가 있어 건너뛰었습니다.)`}
        </Alert>
      )}
      {integration && integration.status !== "disconnected" && (
        <KeyExpiryAlert expiresAt={integration.key_expires_at} estimated={integration.key_expiry_estimated} />
      )}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">{profile?.business_name ? `${profile.business_name}님, 안녕하세요` : "안녕하세요"}</h1>
          <p className="mt-1 text-sm text-navy-500">
            {plan?.name ?? "-"} 요금제 · 상품 {formatNumber(summary.productCount)} / {formatProductLimit(plan?.max_products)}
          </p>
        </div>
        <ButtonLink href="/products/new" variant="secondary">상품 추가</ButtonLink>
      </div>

      {showChecklist && <OnboardingChecklist steps={steps} />}
      {summary.productCount > 0 && <RiskCard hasSalesData={hasSalesData} atRisk={needsOrder.length} lostRevenue={lostRevenue} missingPrice={missingPrice} spiking={spiking.length} />}
      <SpikeCard rows={spiking} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="전체 상품" value={`${formatNumber(summary.productCount)}개`} icon={<Package className="h-4 w-4" />} hint={`판매중 ${formatNumber(summary.activeCount)}개`} />
        <StatCard label="총 재고 수량" value={`${formatNumber(summary.totalStock)}개`} icon={<Boxes className="h-4 w-4" />} hint="판매중 상품 기준" />
        <StatCard
          label="발주 필요"
          value={hasSalesData ? `${formatNumber(needsOrder.length)}개` : "-"}
          icon={<ClipboardList className="h-4 w-4" />}
          tone="amber"
          hint={hasSalesData ? "판매 예측 기준 · 재고 부족 포함" : "주문을 불러오면 계산됩니다"}
        />
        <StatCard
          label="재고 부족"
          value={`${formatNumber(summary.outCount + summary.lowCount)}개`}
          icon={<PackageX className="h-4 w-4" />}
          tone="red"
          hint={`품절 ${formatNumber(summary.outCount)} · 안전재고 이하 ${formatNumber(summary.lowCount)}`}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="최근 30일 판매량">
          {hasAnySales ? (
            <SalesChart data={dailySales} />
          ) : (
            <Pending>쿠팡 연동에서 &lsquo;주문 불러오기&rsquo;를 실행하면 판매량 그래프가 표시됩니다.</Pending>
          )}
        </Card>
        <Card
          title="재고 부족 상품"
          actions={
            <Link href="/products?stock=low" className="text-sm font-medium text-brand-600 hover:underline">
              전체 보기
            </Link>
          }
        >
          {summary.lowStockItems.length === 0 ? (
            summary.productCount === 0 ? (
              <Pending>상품을 등록하면 재고 부족 상품이 여기에 표시됩니다.</Pending>
            ) : (
              <p className="flex items-center gap-2 text-sm text-emerald-700">모든 상품의 재고가 안전 재고보다 많습니다.</p>
            )
          ) : (
            <ul className="divide-y divide-navy-100">
              {summary.lowStockItems.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                  <Link href={`/products/${p.id}`} className="min-w-0 hover:underline">
                    <p className="truncate text-sm font-medium text-navy-900">{p.name}</p>
                    <p className="truncate text-xs text-navy-500">{p.option_name ?? p.sku}</p>
                  </Link>
                  <div className="flex shrink-0 items-center gap-2 text-sm tabular-nums">
                    <span>
                      <strong>{formatNumber(p.current_stock)}</strong>
                      <span className="text-navy-500"> / {formatNumber(p.safety_stock)}</span>
                    </span>
                    <StockBadge state={p.stock_state} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card
          title="발주 추천"
          actions={
            <Link href="/reorder" className="text-sm font-medium text-brand-600 hover:underline">
              전체 보기
            </Link>
          }
        >
          {!hasSalesData ? (
            <Pending>주문을 불러오면 추천 발주량이 계산됩니다.</Pending>
          ) : needsOrder.length === 0 ? (
            <p className="text-sm text-emerald-700">지금 발주가 필요한 상품이 없습니다.</p>
          ) : (
            <ul className="divide-y divide-navy-100">
              {needsOrder.slice(0, 6).map(({ product: p, forecast: f }) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <Link href={`/products/${p.id}`} className="min-w-0 hover:underline">
                    <p className="truncate font-medium text-navy-900">{p.name}</p>
                    {p.option_name && <p className="truncate text-xs text-navy-500">{p.option_name}</p>}
                  </Link>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="tabular-nums text-navy-700">{f.recommendedQty != null ? `${formatNumber(f.recommendedQty)}개` : "-"}</span>
                    <ForecastBadge status={f.status} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="최근 재고 변동">
          <MovementList movements={movements} showProduct />
        </Card>
        <Card
          title="쿠팡 연동 상태"
          actions={
            <Link href="/integrations" className="text-sm font-medium text-brand-600 hover:underline">
              관리
            </Link>
          }
        >
          <div className="space-y-2 text-sm">
            <p className="flex flex-wrap items-center gap-2">
              <Badge tone={coupangStatus.tone}>{coupangStatus.label}</Badge>
              {integration?.mode === "mock" && <Badge tone="amber">테스트(Mock) 모드</Badge>}
            </p>
            <p className="text-navy-500">최근 동기화: {integration?.last_synced_at ? formatDateTime(integration.last_synced_at) : "없음"}</p>
            {integration?.last_error && <p className="text-red-700">{integration.last_error}</p>}

          </div>
        </Card>
      </div>
    </div>
  );
}
