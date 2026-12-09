import type { Metadata } from "next";
import { Boxes } from "lucide-react";
import { MovementList } from "@/components/products/movement-list";
import { ProductFilters } from "@/components/products/product-filters";
import { ForecastTable } from "@/components/inventory/forecast-table";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button-link";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { requireUser } from "@/lib/auth/session";
import { getForecasts } from "@/lib/data/inventory";
import { listProducts, listStockMovements, PRODUCT_PAGE_SIZE } from "@/lib/data/products";
import { MIN_HISTORY_DAYS } from "@/lib/inventory/calc";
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
  const forecasts = await getForecasts(user.id, rows);
  const noSalesData = [...forecasts.values()].every((f) => f.sales30d === null);

  return (
    <div>
      <PageHeader
        title="재고 관리"
        description="최근 30일 판매량으로 품절 시점과 추천 발주량을 계산합니다. 상품을 눌러 재고를 조정할 수 있습니다."
      />
      {noSalesData && rows.length > 0 && (
        <div className="mb-4">
          <Alert tone="info">
            아직 주문 데이터가 없어 판매 예측을 계산할 수 없습니다. 쿠팡 연동에서 &lsquo;주문 불러오기&rsquo;를 실행해 주세요.
          </Alert>
        </div>
      )}
      <p className="mb-3 text-xs text-navy-500">
        &lsquo;데이터 부족&rsquo;: 판매 기록이 {MIN_HISTORY_DAYS}일 미만이거나 최근 30일 판매가 없는 상품입니다. 추천 발주량 = 하루 평균 × (리드타임 + 7일) + 안전 재고 − 현재 재고. &lsquo;급증&rsquo;: 최근 3일 판매가 평소의 2배 이상(3일 동안 5개 이상)인 상품입니다.
      </p>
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
              <ForecastTable products={rows} forecasts={forecasts} />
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
