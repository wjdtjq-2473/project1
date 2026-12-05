import type { Metadata } from "next";
import { ComingSoon } from "@/components/ui/coming-soon";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "주문 내역" };

export default async function OrdersPage() {
  await requireUser("/orders");
  return (
    <ComingSoon
      title="주문 내역"
      description="쿠팡 주문을 자동으로 수집해 재고에 반영하는 기능입니다. 실제 쿠팡 연동 전에는 테스트 데이터로 먼저 제공됩니다."
      items={["주문 목록과 상세, 주문 상태 추적", "중복 수집 방지", "취소 주문 재고 복구, 반품은 확인 후 재고 반영"]}
    />
  );
}
