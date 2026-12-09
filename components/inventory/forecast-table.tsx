import Link from "next/link";
import { ForecastBadge } from "@/components/inventory/forecast-badge";
import { SpikeBadge } from "@/components/inventory/spike-badge";
import type { Forecast } from "@/lib/data/inventory";
import { formatNumber } from "@/lib/format";
import { fmtCover, fmtDaily, fmtUnits } from "@/lib/inventory/format";
import type { Product } from "@/lib/products/types";

/** Stock with sales-based forecast. Table on desktop, cards on mobile. */
export function ForecastTable({ products, forecasts }: { products: Product[]; forecasts: Map<string, Forecast> }) {
  return (
    <>
      <div className="hidden overflow-x-auto rounded-xl border border-navy-100 bg-white md:block">
        <table className="w-full text-sm">
          <thead className="bg-navy-50 text-left text-xs font-semibold tracking-wide text-navy-500">
            <tr>
              <th scope="col" className="px-4 py-3">상품명 / 옵션</th>
              <th scope="col" className="px-3 py-3 text-right">현재 재고</th>
              <th scope="col" className="px-3 py-3 text-right">30일 판매</th>
              <th scope="col" className="px-3 py-3 text-right">하루 평균</th>
              <th scope="col" className="px-3 py-3 text-right">품절까지</th>
              <th scope="col" className="px-3 py-3 text-right">추천 발주</th>
              <th scope="col" className="px-4 py-3">상태</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-navy-100">
            {products.map((p) => {
              const f = forecasts.get(p.id);
              return (
                <tr key={p.id} className="hover:bg-navy-50/60">
                  <td className="px-4 py-3">
                    <Link href={`/products/${p.id}`} className="font-semibold text-navy-900 hover:text-brand-600 hover:underline">
                      {p.name}
                    </Link>
                    <p className="text-xs text-navy-500">
                      {p.option_name ? `${p.option_name} · ` : ""}
                      <span className="font-mono">{p.sku}</span>
                    </p>
                  </td>
                  <td className="px-3 py-3 text-right font-semibold tabular-nums">{formatNumber(p.current_stock)}</td>
                  <td className="px-3 py-3 text-right tabular-nums text-navy-700">{fmtUnits(f?.sales30d)}</td>
                  <td className="px-3 py-3 text-right tabular-nums text-navy-700">{fmtDaily(f)}</td>
                  <td className="px-3 py-3 text-right tabular-nums text-navy-700">{fmtCover(f)}</td>
                  <td className="px-3 py-3 text-right tabular-nums text-navy-700">{fmtUnits(f?.recommendedQty)}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {f && <ForecastBadge status={f.status} />}
                      {f?.spike && <SpikeBadge spike={f.spike} />}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ul className="space-y-2 md:hidden">
        {products.map((p) => {
          const f = forecasts.get(p.id);
          return (
            <li key={p.id}>
              <Link href={`/products/${p.id}`} className="block rounded-xl border border-navy-100 bg-white p-4 active:bg-navy-50">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-navy-900">{p.name}</p>
                    <p className="truncate text-xs text-navy-500">
                      {p.option_name ? `${p.option_name} · ` : ""}
                      <span className="font-mono">{p.sku}</span>
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {f && <ForecastBadge status={f.status} />}
                    {f?.spike && <SpikeBadge spike={f.spike} />}
                  </div>
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <dt className="text-navy-500">재고</dt>
                    <dd className="text-sm font-semibold text-navy-900">{formatNumber(p.current_stock)}</dd>
                  </div>
                  <div>
                    <dt className="text-navy-500">하루 평균</dt>
                    <dd className="text-sm text-navy-900">{fmtDaily(f)}</dd>
                  </div>
                  <div>
                    <dt className="text-navy-500">품절까지</dt>
                    <dd className="text-sm text-navy-900">{fmtCover(f)}</dd>
                  </div>
                </dl>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
