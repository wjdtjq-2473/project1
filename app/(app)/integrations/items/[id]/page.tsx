import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, PackagePlus } from "lucide-react";
import { linkCoupangItemAction, unlinkCoupangItemAction } from "@/app/(app)/integrations/actions";
import { ActionButton } from "@/components/integrations/action-button";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button-link";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { requireUser } from "@/lib/auth/session";
import { getCoupangItem } from "@/lib/data/integrations";
import { listProducts, PRODUCT_PAGE_SIZE } from "@/lib/data/products";
import { formatNumber } from "@/lib/format";
import { uuidSchema } from "@/lib/integrations/validation";
import { productListQuerySchema } from "@/lib/products/validation";
import { buildQuery, firstValues } from "@/lib/search-params";

export const metadata: Metadata = { title: "쿠팡 옵션 연결" };

export default async function CoupangItemLinkPage(props: PageProps<"/integrations/items/[id]">) {
  const { id } = await props.params;
  const user = await requireUser(`/integrations/items/${id}`);
  if (!uuidSchema.safeParse(id).success) notFound();

  const sp = firstValues(await props.searchParams);
  const query = productListQuerySchema.parse({ q: sp.q, page: sp.page });
  const [item, { rows, total }] = await Promise.all([getCoupangItem(user.id, id), listProducts(user.id, query)]);
  if (!item) notFound();

  const base = `/integrations/items/${id}`;

  return (
    <div className="max-w-4xl space-y-6">
      <Link href="/integrations" className="inline-flex items-center gap-1 text-sm text-navy-500 hover:text-navy-800">
        <ArrowLeft className="h-4 w-4" aria-hidden />
        쿠팡 연동으로
      </Link>
      <PageHeader title="쿠팡 옵션 연결" description="이 쿠팡 옵션의 주문이 들어오면, 연결한 내 상품의 재고에 반영됩니다." />
      {sp.notice === "unlinked" && <Alert tone="success">연결을 해제했습니다.</Alert>}

      <Card title="쿠팡 옵션">
        <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-2 text-sm">
          <dt className="text-navy-500">상품명</dt>
          <dd className="flex flex-wrap items-center gap-2 text-navy-900">
            {item.item_name ?? "-"}
            {item.data_source === "mock" && <Badge tone="amber">테스트 데이터</Badge>}
          </dd>
          <dt className="text-navy-500">옵션</dt>
          <dd className="text-navy-900">{item.option_name ?? "-"}</dd>
          <dt className="text-navy-500">옵션 ID</dt>
          <dd className="font-mono text-navy-900">{item.vendor_item_id}</dd>
          <dt className="text-navy-500">연결된 내 상품</dt>
          <dd className="text-navy-900">
            {item.products ? (
              <Link href={`/products/${item.products.id}`} className="text-brand-700 hover:underline">
                {item.products.name}
                {item.products.option_name ? ` (${item.products.option_name})` : ""} · <span className="font-mono">{item.products.sku}</span>
              </Link>
            ) : (
              <Badge tone="gray">미연결</Badge>
            )}
          </dd>
        </dl>
        {item.products && (
          <div className="mt-4 border-t border-navy-100 pt-4">
            <ActionButton
              action={unlinkCoupangItemAction.bind(null, item.id)}
              pendingText="해제 중…"
              variant="danger"
              confirmText="연결을 해제할까요? 이후 이 옵션의 주문은 재고에 반영되지 않습니다."
            >
              연결 해제
            </ActionButton>
          </div>
        )}
      </Card>

      <Card
        title="연결할 내 상품 선택"
        actions={
          <ButtonLink href={`/products/new?coupangItem=${item.id}`} variant="secondary">
            <PackagePlus className="h-4 w-4" aria-hidden />새 상품으로 등록
          </ButtonLink>
        }
      >
        <form method="get" action={base} className="mb-4 flex gap-2" role="search">
          <label htmlFor="q" className="sr-only">
            내 상품 검색
          </label>
          <input
            id="q"
            name="q"
            type="search"
            defaultValue={query.q}
            maxLength={50}
            placeholder="상품명, SKU, 옵션명 검색"
            className="flex-1 rounded-lg border border-navy-200 bg-white px-3 py-2 text-sm shadow-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
          />
          <button type="submit" className="rounded-lg border border-navy-200 bg-white px-4 py-2 text-sm font-semibold text-navy-800 hover:bg-navy-50">
            검색
          </button>
        </form>
        <p className="mb-3 text-xs text-navy-500">상품명이 비슷해도 자동으로 연결하지 않습니다. 같은 상품인지 확인한 뒤 선택해 주세요.</p>

        {rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-navy-500">
            {query.q ? "검색 결과가 없습니다." : "등록된 상품이 없습니다. '새 상품으로 등록'을 눌러 주세요."}
          </p>
        ) : (
          <ul className="divide-y divide-navy-100">
            {rows.map((p) => {
              const current = item.product_id === p.id;
              return (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0 text-sm">
                    <p className="font-medium text-navy-900">
                      {p.name}
                      {p.option_name ? <span className="text-navy-500"> ({p.option_name})</span> : null}
                    </p>
                    <p className="text-navy-500">
                      <span className="font-mono">{p.sku}</span> · 재고 {formatNumber(p.current_stock)}개
                    </p>
                  </div>
                  {current ? (
                    <Badge tone="green">현재 연결됨</Badge>
                  ) : (
                    <ActionButton action={linkCoupangItemAction.bind(null, item.id, p.id)} pendingText="연결 중…">
                      이 상품과 연결
                    </ActionButton>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <Pagination
          page={query.page}
          pageSize={PRODUCT_PAGE_SIZE}
          total={total}
          hrefFor={(p) => `${base}${buildQuery({ q: query.q, page: p })}`}
        />
      </Card>
    </div>
  );
}
