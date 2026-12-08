import Link from "next/link";
import { formatKRW, formatNumber } from "@/lib/format";
import type { StockoutLoss } from "@/lib/inventory/calc";

/**
 * "How much a stock-out may cost if you order today" for one product.
 * Shows no guess without sales data, and asks for the sale price when missing.
 */
export function LossCell({ loss, productId }: { loss: StockoutLoss | null; productId: string }) {
  if (!loss) return <span className="text-navy-500" title="판매 기록이 부족해 계산하지 않았습니다">-</span>;
  if (loss.lostUnits === 0) return <span className="text-navy-500">없음</span>;
  return (
    <span className="inline-flex flex-col items-end">
      {loss.lostRevenue !== null ? (
        <span className="font-semibold text-red-700">약 {formatKRW(loss.lostRevenue)}</span>
      ) : (
        <Link href={`/products/${productId}/edit`} className="text-xs font-medium text-brand-700 hover:underline">
          판매가 입력
        </Link>
      )}
      <span className="text-xs text-navy-500">
        {formatNumber(loss.lostUnits)}개 · {formatNumber(loss.gapDays)}일 품절
      </span>
    </span>
  );
}
