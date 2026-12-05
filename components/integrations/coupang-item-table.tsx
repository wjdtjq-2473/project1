import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import type { CoupangItem } from "@/lib/integrations/types";

export function CoupangItemTable({ items }: { items: CoupangItem[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr className="border-b border-navy-100 text-left text-navy-500">
            <th className="py-2 pr-3 font-medium">쿠팡 상품 / 옵션</th>
            <th className="py-2 pr-3 font-medium">옵션 ID (vendorItemId)</th>
            <th className="py-2 pr-3 font-medium">연결된 내 상품</th>
            <th className="py-2 font-medium">
              <span className="sr-only">관리</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-navy-100">
          {items.map((i) => (
            <tr key={i.id}>
              <td className="py-2.5 pr-3">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-navy-900">{i.item_name ?? "-"}</span>
                  {i.data_source === "mock" && <Badge tone="amber">테스트 데이터</Badge>}
                </div>
                {i.option_name && <p className="text-navy-500">{i.option_name}</p>}
              </td>
              <td className="py-2.5 pr-3 font-mono text-navy-700">{i.vendor_item_id}</td>
              <td className="py-2.5 pr-3">
                {i.products ? (
                  <Link href={`/products/${i.products.id}`} className="text-brand-700 hover:underline">
                    {i.products.name}
                    {i.products.option_name ? ` (${i.products.option_name})` : ""}
                    <span className="ml-1 font-mono text-xs text-navy-500">{i.products.sku}</span>
                  </Link>
                ) : (
                  <Badge tone="gray">미연결</Badge>
                )}
              </td>
              <td className="py-2.5 text-right">
                <Link
                  href={`/integrations/items/${i.id}`}
                  className="whitespace-nowrap rounded-lg border border-navy-200 bg-white px-3 py-1.5 font-medium text-navy-800 hover:bg-navy-50"
                >
                  {i.products ? "연결 변경" : "연결하기"}
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
