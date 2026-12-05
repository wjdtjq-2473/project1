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
import { getMyIntegration } from "@/lib/data/integrations";
import { getDashboardSummary, listStockMovements } from "@/lib/data/products";
import { formatDateTime, formatNumber } from "@/lib/format";
import { INTEGRATION_STATUS } from "@/lib/integrations/types";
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
  const [profile, plan, summary, movements, integration, sp] = await Promise.all([
    getMyProfile(user.id),
    getMyPlan(user.id),
    getDashboardSummary(user.id),
    listStockMovements(user.id, { limit: 8 }),
    getMyIntegration(user.id),
    props.searchParams.then(firstValues),
  ]);
  const coupangStatus = INTEGRATION_STATUS[integration?.status ?? "disconnected"];

  return (
    <div className="space-y-6">
      {sp.notice === "password-updated" && <Alert tone="success">비밀번호가 변경되었습니다.</Alert>}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">{profile?.business_name ? `${profile.business_name}님, 안녕하세요` : "안녕하세요"}</h1>
          <p className="mt-1 text-sm text-navy-500">
            {plan?.name ?? "-"} 요금제 · 상품 {formatNumber(summary.productCount)} / {formatNumber(plan?.max_products ?? 0)}개
          </p>
        </div>
        <ButtonLink href="/products/new" variant="secondary">상품 추가</ButtonLink>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="전체 상품" value={`${formatNumber(summary.productCount)}개`} icon={<Package className="h-4 w-4" />} hint={`판매중 ${formatNumber(summary.activeCount)}개`} />
        <StatCard label="총 재고 수량" value={`${formatNumber(summary.totalStock)}개`} icon={<Boxes className="h-4 w-4" />} hint="판매중 상품 기준" />
        <StatCard label="발주 필요" value="-" icon={<ClipboardList className="h-4 w-4" />} tone="amber" hint="판매 데이터 연동 후 계산" />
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
          <Pending>쿠팡 주문 수집 기능이 제공되면 판매량 그래프가 표시됩니다.</Pending>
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
        <Card title="발주 추천">
          <Pending>판매 데이터가 쌓이면 추천 발주량이 계산됩니다.</Pending>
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
            <p className="text-navy-500">주문 수집은 다음 단계에서 제공됩니다.</p>
          </div>
        </Card>
      </div>
    </div>
  );
}
