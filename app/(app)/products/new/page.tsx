import type { Metadata } from "next";
import { createProductAction } from "@/app/(app)/products/actions";
import { ProductForm } from "@/components/products/product-form";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button-link";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { getMyPlan } from "@/lib/data/account";
import { countProducts } from "@/lib/data/products";
import { formatNumber } from "@/lib/format";

export const metadata: Metadata = { title: "상품 추가" };

export default async function NewProductPage() {
  const user = await requireUser("/products/new");
  const [plan, count] = await Promise.all([getMyPlan(user.id), countProducts(user.id)]);
  const atLimit = plan ? count >= plan.max_products : false;

  return (
    <div className="max-w-3xl">
      <PageHeader title="상품 추가" description="재고를 관리할 상품(옵션) 하나를 등록합니다. 옵션이 여러 개면 옵션마다 등록해 주세요." />
      {atLimit ? (
        <div className="space-y-4">
          <Alert tone="info">
            현재 요금제({plan?.name})에서는 상품을 최대 {formatNumber(plan?.max_products ?? 0)}개까지 등록할 수 있습니다.
          </Alert>
          <ButtonLink href="/billing">요금제 보기</ButtonLink>
        </div>
      ) : (
        <Card>
          <ProductForm action={createProductAction} cancelHref="/products" />
        </Card>
      )}
    </div>
  );
}
