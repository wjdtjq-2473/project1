import type { Metadata } from "next";
import { PackageCheck } from "lucide-react";
import { BulkCreateForm } from "@/components/integrations/bulk-create-form";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button-link";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { getMyPlan } from "@/lib/data/account";
import { listUnlinkedCoupangItems } from "@/lib/data/integrations";
import { countProducts } from "@/lib/data/products";
import { getCoupangMode } from "@/lib/env.server";
import { formatNumber } from "@/lib/format";
import { formatProductLimit } from "@/lib/plans";
import { BULK_MAX_ROWS } from "@/lib/products/bulk";
import { firstValues } from "@/lib/search-params";
import { bulkCreateFromCoupangAction } from "./actions";

export const metadata: Metadata = { title: "쿠팡 옵션으로 상품 만들기" };

export default async function BulkCreatePage(props: PageProps<"/integrations/bulk">) {
  const user = await requireUser("/integrations/bulk");
  const sp = firstValues(await props.searchParams);
  const mode = getCoupangMode();
  const [{ items, total }, plan, count] = await Promise.all([listUnlinkedCoupangItems(user.id, mode, BULK_MAX_ROWS), getMyPlan(user.id), countProducts(user.id)]);
  const room = plan?.max_products == null ? null : Math.max(0, plan.max_products - count);

  return (
    <div className="space-y-6">
      <PageHeader
        title="쿠팡 옵션으로 상품 한 번에 만들기"
        description="쿠팡에서 불러온 옵션마다 '지금 창고에 있는 수량'만 적으면 상품이 만들어지고, 그 옵션과 바로 연결됩니다."
        actions={mode === "mock" ? <Badge tone="amber">테스트(Mock) 모드</Badge> : undefined}
      />
      {sp.notice === "connected" && (
        <Alert tone="success">쿠팡을 연결하고 상품과 최근 30일 주문을 불러왔습니다. 이제 지금 재고만 적어 주세요.</Alert>
      )}
      {mode === "mock" && <Alert tone="info">테스트(Mock) 모드입니다. 아래 쿠팡 상품은 모두 테스트 데이터입니다.</Alert>}

      {items.length === 0 ? (
        <EmptyState
          icon={<PackageCheck className="h-10 w-10" aria-hidden />}
          title="연결할 쿠팡 옵션이 없습니다"
          description="쿠팡을 연결하고 '상품 불러오기'를 하면 여기에 나타납니다. 이미 모두 연결했다면 할 일이 없어요."
          action={<ButtonLink href="/integrations">쿠팡 연동으로 가기</ButtonLink>}
        />
      ) : (
        <>
          <ul className="list-disc space-y-1 pl-5 text-sm text-navy-700">
            <li>
              연결 안 된 옵션 {formatNumber(total)}개{total > items.length ? ` 중 ${formatNumber(items.length)}개를 보여 줍니다. 만든 뒤 다시 열면 나머지가 나와요` : ""}.
            </li>
            <li>상품은 쿠팡 <strong>옵션 ID</strong>로 연결합니다. 이름이 비슷하다고 자동으로 묶지 않아요.</li>
            <li>판매가를 적으면 &lsquo;품절로 놓칠 수 있는 금액&rsquo;을 보여 드려요. 비워 두고 나중에 적어도 됩니다.</li>
            {room !== null && (
              <li>
                지금 요금제({plan?.name})로는 {formatProductLimit(plan?.max_products)}까지, <strong>{formatNumber(room)}개</strong> 더 만들 수 있습니다.
              </li>
            )}
          </ul>
          <BulkCreateForm items={items} action={bulkCreateFromCoupangAction} />
        </>
      )}
    </div>
  );
}
