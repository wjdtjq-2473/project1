import type { Metadata } from "next";
import { Boxes } from "lucide-react";
import { MovementList } from "@/components/products/movement-list";
import { ProductFilters } from "@/components/products/product-filters";
import { ProductTable } from "@/components/products/product-table";
import { ButtonLink } from "@/components/ui/button-link";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { requireUser } from "@/lib/auth/session";
import { listProducts, listStockMovements, PRODUCT_PAGE_SIZE } from "@/lib/data/products";
import { productListQuerySchema } from "@/lib/products/validation";
import { buildQuery, firstValues } from "@/lib/search-params";

export const metadata: Metadata = { title: "재고 관리" };

export default async function InventoryPage(props: PageProps<"/inventory">) {
  const user = await requireUser("/inventory");
  const query = productListQuerySchema.parse(firstValues(await props.searchParams));
  const [{ rows, total }, movements] = await Promise.all([
    listProducts(user.id, query),
    listStockMovements(user.id, { limit: 15 }),
  ]);

  return (
    <div>
      <PageHeader
        title="재고 관리"
        description="상품을 눌러 재고를 조정하세요. 모든 변경은 기록으로 남습니다."
      />
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <ProductFilters query={query} action="/inventory" />
          {rows.length === 0 ? (
            <EmptyState
              icon={<Boxes className="h-10 w-10" />}
              title="표시할 상품이 없습니다"
              action={<ButtonLink href="/products/new">상품 추가</ButtonLink>}
            />
          ) : (
            <>
              <ProductTable products={rows} />
              <Pagination
                page={query.page}
                pageSize={PRODUCT_PAGE_SIZE}
                total={total}
                hrefFor={(page) => `/inventory${buildQuery({ q: query.q, status: query.status, stock: query.stock, page })}`}
              />
            </>
          )}
        </div>
        <Card title="최근 재고 변동">
          <MovementList movements={movements} showProduct />
        </Card>
      </div>
    </div>
  );
}
