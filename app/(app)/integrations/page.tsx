import type { Metadata } from "next";
import { ComingSoon } from "@/components/ui/coming-soon";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "쿠팡 연동" };

export default async function IntegrationsPage() {
  await requireUser("/integrations");
  return (
    <ComingSoon
      title="쿠팡 연동"
      description="쿠팡 판매자 계정을 연결하는 기능입니다. 현재 실제 쿠팡 API 연동은 제공되지 않으며, 먼저 테스트(Mock) 모드로 제공될 예정입니다."
      items={["Access Key · Secret Key · Vendor ID 등록 (서버에 암호화 저장)", "연결 테스트와 연결 상태 표시", "수동 및 자동 동기화"]}
    />
  );
}
