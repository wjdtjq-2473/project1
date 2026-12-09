import type { Metadata } from "next";
import Link from "next/link";
import { ClipboardCheck, Download } from "lucide-react";
import { ForecastBadge } from "@/components/inventory/forecast-badge";
import { SpikeBadge } from "@/components/inventory/spike-badge";
import { LossCell } from "@/components/inventory/loss-cell";
import { Alert } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { getReorderRows } from "@/lib/data/reorder";
import { formatKRW, formatNumber } from "@/lib/format";
import { MIN_HISTORY_DAYS, REVIEW_PERIOD_DAYS, SALES_WINDOW_DAYS } from "@/lib/inventory/calc";
import { fmtCover, fmtDaily, fmtUnits } from "@/lib/inventory/format";
import { parseReorderFilter, REORDER_FILTERS, summarizeReorder } from "@/lib/reorder/build";
import { firstValues } from "@/lib/search-params";

export const metadata: Metadata = { title: "발주 추천" };

// Not buildQuery(): it drops the value "all", which is a real filter here.
const withFilter = (path: string, filter: string) => (filter === "needed" ? path : `${path}?filter=${encodeURIComponent(filter)}`);

export default async function ReorderPage(props: PageProps<"/reorder">) {
  const user = await requireUser("/reorder");
  const sp = firstValues(await props.searchParams);
  const filter = parseReorderFilter(sp.filter);
  const { rows, activeCount, hasSalesData } = await getReorderRows(user.id, filter);
  const totals = summarizeReorder(rows);

  return (
    <div className="space-y-6">
      <PageHeader
        title="발주 추천"
        description="최근 30일 판매량을 바탕으로 지금 발주할 상품과 수량을 급한 순서대로 보여 줍니다."
        actions={
          rows.length > 0 ? (
            <a
              href={withFilter("/reorder/export", filter)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-navy-200 bg-white px-4 py-2 text-sm font-semibold text-navy-800 hover:bg-navy-50"
            >
              <Download className="h-4 w-4" aria-hidden />
              CSV 내려받기
            </a>
          ) : undefined
        }
      />

      {!hasSalesData && activeCount > 0 && (
        <Alert tone="info">
          아직 주문 데이터가 없어 추천 발주량을 계산할 수 없습니다. 쿠팡 연동에서 &lsquo;주문 불러오기&rsquo;를 실행해 주세요. 재고가 안전 재고
          이하인 상품은 판매 데이터 없이도 &lsquo;재고 부족&rsquo;으로 표시됩니다.
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-navy-100 bg-white p-4">
          <p className="text-sm text-navy-500">대상 상품</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{formatNumber(totals.products)}개</p>
        </div>
        <div className="rounded-xl border border-navy-100 bg-white p-4">
          <p className="text-sm text-navy-500">추천 발주량 합계</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{formatNumber(totals.units)}개</p>
        </div>
        <div className="rounded-xl border border-navy-100 bg-white p-4">
          <p className="text-sm text-navy-500">예상 발주 금액</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{formatKRW(totals.cost)}</p>
          {totals.missingCost > 0 && (
            <p className="mt-1 text-xs text-navy-500">매입 단가가 없는 상품 {formatNumber(totals.missingCost)}개는 금액에서 빠졌습니다.</p>
          )}
        </div>
        <div className="rounded-xl border border-red-200 bg-red-50/60 p-4" data-loss-total>
          <p className="text-sm text-red-800">품절로 놓칠 수 있는 매출</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-red-700">약 {formatKRW(totals.lostRevenue)}</p>
          <p className="mt-1 text-xs text-red-800/80">
            지금 발주해도 도착 전까지 못 파는 양 기준
            {totals.missingPrice > 0 && ` · 판매가가 없는 상품 ${formatNumber(totals.missingPrice)}개는 빠졌습니다`}
          </p>
        </div>
      </div>

      <Card>
        <nav className="mb-4 flex flex-wrap gap-2" aria-label="상태 필터">
          {REORDER_FILTERS.map((f) => (
            <Link
              key={f.value}
              href={withFilter("/reorder", f.value)}
              aria-current={filter === f.value ? "page" : undefined}
              className={`rounded-full px-3 py-1 text-sm font-medium ${
                filter === f.value ? "bg-navy-900 text-white" : "border border-navy-200 bg-white text-navy-700 hover:bg-navy-50"
              }`}
            >
              {f.label}
            </Link>
          ))}
        </nav>

        {rows.length === 0 ? (
          <EmptyState
            icon={<ClipboardCheck className="h-10 w-10" aria-hidden />}
            title={activeCount === 0 ? "판매 중인 상품이 없습니다" : "지금 발주가 필요한 상품이 없습니다"}
            description={activeCount === 0 ? undefined : "다른 필터를 선택하면 주의 상품이나 전체 상품을 볼 수 있습니다."}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm" data-testid="reorder-table">
              <thead className="bg-navy-50 text-left text-xs font-semibold text-navy-500">
                <tr>
                  <th scope="col" className="px-3 py-3">상품명 / 옵션</th>
                  <th scope="col" className="px-3 py-3">상태</th>
                  <th scope="col" className="px-3 py-3 text-right">현재 재고</th>
                  <th scope="col" className="px-3 py-3 text-right">하루 평균</th>
                  <th scope="col" className="px-3 py-3 text-right">품절까지</th>
                  <th scope="col" className="px-3 py-3 text-right">리드타임</th>
                  <th scope="col" className="px-3 py-3 text-right">추천 발주량</th>
                  <th scope="col" className="px-3 py-3 text-right">예상 금액</th>
                  <th scope="col" className="px-3 py-3 text-right">놓칠 수 있는 매출</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-navy-100">
                {rows.map(({ product: p, forecast: f, estimatedCost, loss }) => (
                  <tr key={p.id} data-product-id={p.id}>
                    <td className="px-3 py-3">
                      <Link href={`/products/${p.id}`} className="font-semibold text-navy-900 hover:text-brand-600 hover:underline">
                        {p.name}
                      </Link>
                      <p className="text-xs text-navy-500">
                        {p.option_name ? `${p.option_name} · ` : ""}
                        <span className="font-mono">{p.sku}</span>
                      </p>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1">
                        <ForecastBadge status={f.status} />
                        {f.spike && <SpikeBadge spike={f.spike} />}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums">{formatNumber(p.current_stock)}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-navy-700">{fmtDaily(f)}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-navy-700">{fmtCover(f)}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-navy-700">{formatNumber(p.lead_time_days)}일</td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums">{fmtUnits(f.recommendedQty)}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-navy-700">{formatKRW(estimatedCost)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      <LossCell loss={loss} productId={p.id} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.some((r) => r.forecast.recommendedQty === null) && (
              <p className="mt-3 text-xs text-navy-500">
                추천 발주량이 &lsquo;-&rsquo;인 상품은 판매 기록이 부족해 수량을 계산하지 않았습니다. 재고가 안전 재고 이하라면 수량을 직접 정해 주세요.
              </p>
            )}
          </div>
        )}
      </Card>

      <Card title="계산 방법">
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-navy-700">
          <li>하루 평균 판매량 = 최근 {SALES_WINDOW_DAYS}일 판매 수량 ÷ {SALES_WINDOW_DAYS} (취소·반품 제외)</li>
          <li>재발주 기준 = 하루 평균 × 리드타임 + 안전 재고</li>
          <li>
            추천 발주량 = 하루 평균 × (리드타임 + {REVIEW_PERIOD_DAYS}일) + 안전 재고 − 현재 재고 (0보다 작으면 0)
          </li>
          <li>예상 금액 = 매입 단가 × 추천 발주량 (매입 단가를 입력한 상품만)</li>
          <li>
            놓칠 수 있는 매출 = (하루 평균 × 리드타임 − 현재 재고)개 × 판매가. 오늘 발주해도 물건이 도착하기 전까지 재고가 모자라 못 파는 양입니다(판매가를 입력한 상품만, 대략적인 값).
          </li>
          <li>
            상태: 현재 재고가 안전 재고 이하이면 &lsquo;재고 부족&rsquo;, 재발주 기준 이하이면 &lsquo;발주 필요&rsquo;, 남은 일수가 리드타임 +{" "}
            {REVIEW_PERIOD_DAYS}일 이하이면 &lsquo;주의&rsquo;입니다. 판매 기록이 {MIN_HISTORY_DAYS}일 미만이거나 최근 판매가 없으면
            &lsquo;데이터 부족&rsquo;입니다.
          </li>
        </ul>
        <p className="mt-3 text-xs text-navy-500">
          추천은 참고용입니다. 프로모션, 계절, 공급처 사정은 반영하지 않으니 최종 수량은 직접 판단해 주세요. 판매 중지된 상품은 목록에서 빠집니다.
        </p>
      </Card>
    </div>
  );
}
