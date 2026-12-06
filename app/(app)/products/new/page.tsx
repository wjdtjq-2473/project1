import type { Metadata } from "next";
import { createProductAction } from "@/app/(app)/products/actions";
import { ProductForm } from "@/components/products/product-form";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button-link";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { getMyPlan } from "@/lib/data/account";
import { getCoupangItem } from "@/lib/data/integrations";
import { countProducts } from "@/lib/data/products";
import { formatProductLimit, isAtProductLimit } from "@/lib/plans";
import { uuidSchema } from "@/lib/integrations/validation";
import { firstValues } from "@/lib/search-params";

export const metadata: Metadata = { title: "상품 추가" };

export default async function NewProductPage(props: PageProps<"/products/new">) {
  const user = await requireUser("/products/new");
  const sp = firstValues(await props.searchParams);
  const coupangItemId = uuidSchema.safeParse(sp.coupangItem).success ? sp.coupangItem! : null;

  const [plan, count, coupangItem] = await Promise.all([
    getMyPlan(user.id),
    countProducts(user.id),
    coupangItemId ? getCoupangItem(user.id, coupangItemId) : Promise.resolve(null),
  ]);
  const atLimit = plan ? isAtProductLimit(plan.max_products, count) : false;
  // Only an unlinked option can be used as a starting point.
  const source = coupangItem && !coupangItem.product_id ? coupangItem : null;

  return (
    <div className="max-w-3xl">
      <PageHeader title="상품 추가" description="재고를 관리할 상품(옵션) 하나를 등록합니다. 옵션이 여러 개면 옵션마다 등록해 주세요." />
      {atLimit ? (
        <div className="space-y-4">
          <Alert tone="info">
            현재 요금제({plan?.name})에서는 상품을 최대 {formatProductLimit(plan?.max_products)}까지 등록할 수 있습니다.
          </Alert>
          <ButtonLink href="/billing">요금제 보기</ButtonLink>
        </div>
      ) : (
        <div className="space-y-4">
          {source && (
            <Alert tone="info">
              쿠팡 옵션 <span className="font-mono">{source.vendor_item_id}</span>의 정보로 채웠습니다. 등록하면 이 옵션과 자동으로 연결됩니다.
              {source.data_source === "mock" && " (테스트 데이터)"}
            </Alert>
          )}
          {coupangItem && !source && (
            <Alert tone="info">이 쿠팡 옵션은 이미 다른 상품과 연결되어 있어, 일반 상품 등록으로 진행합니다.</Alert>
          )}
          <Card>
            <ProductForm
              action={createProductAction}
              cancelHref={source ? `/integrations/items/${source.id}` : "/products"}
              prefill={
                source ? { coupangItemId: source.id, name: source.item_name ?? "", optionName: source.option_name } : undefined
              }
            />
          </Card>
        </div>
      )}
    </div>
  );
}
