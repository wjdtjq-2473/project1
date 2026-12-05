import type { Metadata } from "next";
import { ComingSoon } from "@/components/ui/coming-soon";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "발주 추천" };

export default async function ReorderPage() {
  await requireUser("/reorder");
  return (
    <ComingSoon
      title="발주 추천"
      description="판매 데이터를 바탕으로 언제, 얼마나 발주해야 하는지 계산해 드리는 기능입니다. 주문 수집 기능이 완성된 뒤 제공됩니다."
      items={["상품별 일평균 판매량과 예상 소진일", "재발주 기준과 추천 발주량 자동 계산", "정상 · 주의 · 발주 필요 · 재고 부족 · 데이터 부족 상태 구분"]}
    />
  );
}
