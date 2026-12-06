import type { Metadata } from "next";
import { PackagePlus, PackageSearch } from "lucide-react";
import { ProductFilters } from "@/components/products/product-filters";
import { ProductTable } from "@/components/products/product-table";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button-link";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { requireUser } from "@/lib/auth/session";
import { getMyPlan } from "@/lib/data/account";
import { countProducts, listProducts, PRODUCT_PAGE_SIZE } from "@/lib/data/products";
import { formatNumber } from "@/lib/format";
import { formatProductLimit, isAtProductLimit } from "@/lib/plans";
import { productListQuerySchema } from "@/lib/products/validation";
import { buildQuery, firstValues } from "@/lib/search-params";

export const metadata: Metadata = { title: "상품 관리" };

const NOTICES: Record<string, string> = { deleted: "상품을 삭제했습니다." };

export default async function ProductsPage(props: PageProps<"/products">) {
  const user = await requireUser("/products");
  const sp = firstValues(await props.searchParams);
  const query = productListQuerySchema.parse(sp);

  const [{ rows, total }, plan, totalCount] = await Promise.all([
    listProducts(user.id, query),
    getMyPlan(user.id),
    countProducts(user.id),
  ]);
  const atLimit = plan ? isAtProductLimit(plan.max_products, totalCount) : false;
  const filtered = Boolean(query.q) || query.status !== "all" || query.stock !== "all";

  return (
    <div>
      <PageHeader
        title="상품 관리"
        description={
          plan ? (
            <>
              등록 상품 <strong className="text-navy-800">{formatNumber(totalCount)}</strong> / {formatProductLimit(plan.max_products)} ({plan.name} 요금제)
            </>
          ) : undefined
        }
        actions={
          atLimit ? (
            <ButtonLink href="/billing" variant="secondary">
              요금제 보기
            </ButtonLink>
          ) : (
            <ButtonLink href="/products/new">
              <PackagePlus className="h-4 w-4" aria-hidden />
              상품 추가
            </ButtonLink>
          )
        }
      />

      {sp.notice && NOTICES[sp.notice] && (
        <div className="mb-4">
          <Alert tone="success">{NOTICES[sp.notice]}</Alert>
        </div>
      )}
      {atLimit && (
        <div className="mb-4">
          <Alert tone="info">현재 요금제의 상품 등록 한도에 도달했습니다. 더 등록하려면 요금제를 변경해 주세요.</Alert>
        </div>
      )}

      <ProductFilters query={query} />

      {rows.length === 0 ? (
        filtered ? (
          <EmptyState
            icon={<PackageSearch className="h-10 w-10" />}
            title="조건에 맞는 상품이 없습니다"
            description="검색어나 필터를 바꿔 보세요."
            action={<ButtonLink href="/products" variant="secondary">필터 초기화</ButtonLink>}
          />
        ) : (
          <EmptyState
            icon={<PackagePlus className="h-10 w-10" />}
            title="아직 등록된 상품이 없습니다"
            description="첫 상품을 등록하고 재고 관리를 시작해 보세요."
            action={<ButtonLink href="/products/new">상품 추가</ButtonLink>}
          />
        )
      ) : (
        <>
          <p className="mb-2 text-sm text-navy-500">총 {formatNumber(total)}개</p>
          <ProductTable products={rows} />
          <Pagination
            page={query.page}
            pageSize={PRODUCT_PAGE_SIZE}
            total={total}
            hrefFor={(page) => `/products${buildQuery({ q: query.q, status: query.status, stock: query.stock, page })}`}
          />
        </>
      )}
    </div>
  );
}
