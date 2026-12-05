import Link from "next/link";
import { formatDateTime, formatNumber } from "@/lib/format";
import { MOVEMENT_REASON_LABELS, type StockMovement } from "@/lib/products/types";

export function MovementList({ movements, showProduct = false }: { movements: StockMovement[]; showProduct?: boolean }) {
  if (movements.length === 0) {
    return <p className="text-sm text-navy-500">아직 재고 변동 기록이 없습니다.</p>;
  }
  return (
    <ul className="divide-y divide-navy-100">
      {movements.map((m) => (
        <li key={m.id} className="flex items-start justify-between gap-3 py-2.5 text-sm">
          <div className="min-w-0">
            <p className="font-medium text-navy-900">
              {MOVEMENT_REASON_LABELS[m.reason]}
              {showProduct && m.products && (
                <>
                  {" · "}
                  <Link href={`/products/${m.product_id}`} className="text-brand-600 hover:underline">
                    {m.products.name}
                    {m.products.option_name ? ` (${m.products.option_name})` : ""}
                  </Link>
                </>
              )}
            </p>
            <p className="text-xs text-navy-500">
              {formatDateTime(m.created_at)}
              {m.note ? ` · ${m.note}` : ""}
            </p>
          </div>
          <div className="shrink-0 text-right tabular-nums">
            <p className={`font-semibold ${m.quantity_delta > 0 ? "text-emerald-700" : "text-red-700"}`}>
              {m.quantity_delta > 0 ? "+" : ""}
              {formatNumber(m.quantity_delta)}
            </p>
            <p className="text-xs text-navy-500">→ {formatNumber(m.stock_after)}개</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
