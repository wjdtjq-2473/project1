import type { BadgeTone } from "@/components/ui/badge";
import type { OrderLineStatus } from "@/lib/coupang/types";

export type OrderLine = {
  id: string;
  quantity: number;
  canceled_quantity: number;
  status: OrderLineStatus;
  ordered_at: string;
  vendor_item_id: string;
  product_id: string | null;
  sale_applied: boolean;
  return_restocked: boolean;
  orders: { external_order_id: string; data_source: "mock" | "live" } | null;
  coupang_items: { item_name: string | null; option_name: string | null } | null;
  products: { id: string; name: string; option_name: string | null; tracking_started_at: string } | null;
};

export const ORDER_STATUS: Record<OrderLineStatus, { label: string; tone: BadgeTone }> = {
  paid: { label: "결제완료", tone: "blue" },
  preparing: { label: "상품준비중", tone: "blue" },
  shipping: { label: "배송중", tone: "blue" },
  delivered: { label: "배송완료", tone: "green" },
  canceled: { label: "취소", tone: "gray" },
  return_requested: { label: "반품요청", tone: "amber" },
  returned: { label: "반품완료", tone: "red" },
};

/** What the line did to StockPilot stock, in plain words. */
export function stockEffect(line: OrderLine): { label: string; tone: BadgeTone } {
  if (line.sale_applied) {
    if (line.status === "canceled") return { label: `차감 후 복구`, tone: "gray" };
    if (line.return_restocked) return { label: `재입고 완료`, tone: "green" };
    if (line.canceled_quantity > 0) return { label: `-${line.quantity} 차감 · ${line.canceled_quantity}개 취소 복구`, tone: "amber" };
    return { label: `-${line.quantity} 차감`, tone: "amber" };
  }
  if (line.return_restocked) return { label: "재입고 완료", tone: "green" };
  if (line.status === "canceled") return { label: "반영 없음", tone: "gray" };
  if (!line.product_id) return { label: "미연결 (미반영)", tone: "gray" };
  if (line.products && line.ordered_at < line.products.tracking_started_at) return { label: "등록 전 주문 (미반영)", tone: "gray" };
  return { label: "반영 대기", tone: "gray" };
}
