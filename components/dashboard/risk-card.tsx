import Link from "next/link";
import { AlertTriangle, ShieldCheck } from "lucide-react";
import { formatKRW, formatNumber } from "@/lib/format";

/**
 * The first thing a seller should see: how many products may sell out before
 * a new order arrives, and roughly how much money that could cost.
 */
export function RiskCard({
  hasSalesData,
  atRisk,
  lostRevenue,
  missingPrice,
  spiking = 0,
}: {
  hasSalesData: boolean;
  /** PHASE 9: products whose sales jumped; the 30-day view may be too calm for them. */
  spiking?: number;
  atRisk: number;
  lostRevenue: number;
  missingPrice: number;
}) {
  if (!hasSalesData) {
    return (
      <section data-risk-card className="rounded-xl border border-navy-100 bg-white p-5">
        <h2 className="text-lg font-bold text-navy-900">품절 위험 상품</h2>
        <p className="mt-1 text-sm text-navy-500">쿠팡 주문을 불러오면 품절 위험 상품과 놓칠 수 있는 금액을 계산해 드려요.</p>
      </section>
    );
  }
  if (atRisk === 0) {
    return (
      <section data-risk-card className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-5">
        <ShieldCheck className="h-8 w-8 shrink-0 text-emerald-600" aria-hidden />
        <div>
          <h2 className="text-lg font-bold text-emerald-900">지금은 품절 위험 상품이 없어요</h2>
          <p className="text-sm text-emerald-800">최근 30일 판매 속도로 보면, 지금 재고로 다음 입고까지 버틸 수 있어요.</p>
          {spiking > 0 && (
            <p data-risk-spike-note className="mt-1 text-sm font-semibold text-orange-800">
              단, 최근 판매가 급증한 상품 {formatNumber(spiking)}개는 아래에서 따로 확인해 주세요. 지금 속도가 이어지면 더 빨리 떨어질 수 있어요.
            </p>
          )}
        </div>
      </section>
    );
  }
  return (
    <section data-risk-card className="rounded-xl border border-red-200 bg-red-50 p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-1 h-8 w-8 shrink-0 text-red-600" aria-hidden />
          <div>
            <h2 className="text-2xl font-bold text-red-800">
              품절 위험 상품 <span data-risk-count>{formatNumber(atRisk)}</span>개
            </h2>
            {lostRevenue > 0 ? (
              <p className="mt-1 text-base text-red-900">
                지금 발주해도 물건이 오기 전에 품절되어 <strong data-risk-loss>약 {formatKRW(lostRevenue)}</strong>의 매출을 놓칠 수 있어요.
              </p>
            ) : (
              <p className="mt-1 text-base text-red-900">재고가 발주 기준 아래로 내려갔어요. 늦기 전에 발주해 주세요.</p>
            )}
            {missingPrice > 0 && (
              <p className="mt-1 text-sm text-red-800/90">
                판매가를 입력하면 손해 금액을 보여 드려요 (판매가 없는 상품 {formatNumber(missingPrice)}개).
              </p>
            )}
          </div>
        </div>
        <Link href="/reorder" className="rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700">
          무엇을 얼마나 주문할지 보기
        </Link>
      </div>
    </section>
  );
}
