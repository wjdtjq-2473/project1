import Link from "next/link";
import { ProductStatusBadge, StockBadge } from "@/components/products/stock-badge";
import { formatNumber } from "@/lib/format";
import type { Product } from "@/lib/products/types";

/** Responsive list: table on desktop, cards on mobile. */
export function ProductTable({ products }: { products: Product[] }) {
  return (
    <>
      <div className="hidden overflow-hidden rounded-xl border border-navy-100 bg-white md:block">
        <table className="w-full text-sm">
          <thead className="bg-navy-50 text-left text-xs font-semibold uppercase tracking-wide text-navy-500">
            <tr>
              <th scope="col" className="px-4 py-3">상품명 / 옵션</th>
              <th scope="col" className="px-4 py-3">SKU</th>
              <th scope="col" className="px-4 py-3 text-right">현재 재고</th>
              <th scope="col" className="px-4 py-3 text-right">안전 재고</th>
              <th scope="col" className="px-4 py-3 text-right">리드타임</th>
              <th scope="col" className="px-4 py-3">재고 상태</th>
              <th scope="col" className="px-4 py-3">판매 상태</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-navy-100">
            {products.map((p) => (
              <tr key={p.id} className="hover:bg-navy-50/60">
                <td className="px-4 py-3">
                  <Link href={`/products/${p.id}`} className="font-semibold text-navy-900 hover:text-brand-600 hover:underline">
                    {p.name}
                  </Link>
                  {p.option_name && <p className="text-xs text-navy-500">{p.option_name}</p>}
                </td>
                <td className="px-4 py-3 font-mono text-xs text-navy-700">{p.sku}</td>
                <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatNumber(p.current_stock)}</td>
                <td className="px-4 py-3 text-right tabular-nums text-navy-500">{formatNumber(p.safety_stock)}</td>
                <td className="px-4 py-3 text-right tabular-nums text-navy-500">{p.lead_time_days}일</td>
                <td className="px-4 py-3">
                  <StockBadge state={p.stock_state} />
                </td>
                <td className="px-4 py-3">
                  <ProductStatusBadge status={p.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="space-y-2 md:hidden">
        {products.map((p) => (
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
                <StockBadge state={p.stock_state} />
              </div>
              <div className="mt-3 flex items-center justify-between text-sm">
                <span className="text-navy-500">
                  재고 <strong className="text-navy-900">{formatNumber(p.current_stock)}</strong> / 안전 {formatNumber(p.safety_stock)}
                </span>
                <ProductStatusBadge status={p.status} />
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
