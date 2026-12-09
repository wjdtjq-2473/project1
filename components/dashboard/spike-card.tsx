import Link from "next/link";
import { Flame } from "lucide-react";
import { formatNumber } from "@/lib/format";
import { SPIKE_RATIO, SPIKE_RECENT_DAYS, type SalesSpike } from "@/lib/inventory/spike";
import { spikeDaysLeft, spikeSummary } from "@/lib/notifications/spike-alert";
import type { Product } from "@/lib/products/types";

const SHOW = 5;

/** Products whose last-3-day sales are at least twice the usual (PHASE 9). Hidden when none. */
export function SpikeCard({ rows }: { rows: { product: Product; spike: SalesSpike }[] }) {
  if (rows.length === 0) return null;
  return (
    <section data-spike-card className="rounded-xl border border-orange-200 bg-orange-50 p-5">
      <div className="flex items-start gap-3">
        <Flame className="mt-1 h-7 w-7 shrink-0 text-orange-600" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-bold text-orange-900">
            판매 급증 <span data-spike-count>{formatNumber(rows.length)}</span>개
          </h2>
          <p className="mt-1 text-sm text-orange-900">
            최근 {SPIKE_RECENT_DAYS}일 판매가 평소의 {SPIKE_RATIO}배 이상이에요. 재고가 예상보다 빨리 떨어질 수 있으니 확인해 주세요.
          </p>
          <ul className="mt-3 divide-y divide-orange-200 rounded-lg bg-white/70">
            {rows.slice(0, SHOW).map(({ product: p, spike }) => (
              <li key={p.id} data-spike-row className="flex flex-col gap-1 px-3 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between">
                <Link href={`/products/${p.id}`} className="min-w-0 hover:underline">
                  <p className="truncate font-semibold text-navy-900">{p.name}</p>
                  {p.option_name && <p className="truncate text-xs text-navy-500">{p.option_name}</p>}
                </Link>
                <div className="shrink-0 text-left sm:text-right">
                  <p className="font-medium text-orange-800">{spikeSummary(spike)}</p>
                  <p className="text-xs text-navy-700">
                    재고 {formatNumber(p.current_stock)}개 · {spikeDaysLeft(spike)}
                  </p>
                  {spike.daysLeftNow <= p.lead_time_days && (
                    <p data-spike-before-arrival className="text-xs font-semibold text-red-700">
                      이 속도가 이어지면 지금 발주해도 도착(리드타임 {formatNumber(p.lead_time_days)}일) 전에 품절될 수 있어요.
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {rows.length > SHOW && (
            <p className="mt-2 text-xs text-orange-900">외 {formatNumber(rows.length - SHOW)}개는 재고 관리 화면에서 볼 수 있어요.</p>
          )}
          <p className="mt-2 text-xs text-orange-900/80">
            추천 발주량은 최근 30일 평균으로 계산해요. 일시적인 급증일 수도 있으니 판매 상황을 보고 정해 주세요.
          </p>
        </div>
      </div>
    </section>
  );
}
