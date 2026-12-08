import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, Pencil } from "lucide-react";
import { adjustStockAction, deleteProductAction } from "@/app/(app)/products/actions";
import { DeleteProductButton } from "@/components/products/delete-product-button";
import { MovementList } from "@/components/products/movement-list";
import { StockAdjustForm } from "@/components/products/stock-adjust-form";
import { ProductStatusBadge, StockBadge } from "@/components/products/stock-badge";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button-link";
import { Card } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/session";
import { ForecastBadge } from "@/components/inventory/forecast-badge";
import { getForecasts } from "@/lib/data/inventory";
import { getProduct, listLinkedCoupangItems, listStockMovements } from "@/lib/data/products";
import { fmtCover, fmtDaily, fmtUnits } from "@/lib/inventory/format";
import { formatDateTime, formatKRW, formatNumber } from "@/lib/format";
import { productIdSchema } from "@/lib/products/validation";
import { firstValues } from "@/lib/search-params";

export const metadata: Metadata = { title: "상품 상세" };

const NOTICES: Record<string, string> = {
  created: "상품을 등록했습니다.",
  created_linked: "상품을 등록하고 쿠팡 옵션과 연결했습니다.",
  created_unlinked: "상품을 등록했습니다. 쿠팡 옵션은 이미 다른 상품과 연결되어 있어 연결하지 않았습니다. 쿠팡 연동 화면에서 확인해 주세요.",
  updated: "변경 내용을 저장했습니다.",
};

export default async function ProductDetailPage(props: PageProps<"/products/[id]">) {
  const { id } = await props.params;
  const user = await requireUser(`/products/${id}`);
  if (!productIdSchema.safeParse(id).success) notFound();

  const [product, movements, coupangItems, sp] = await Promise.all([
    getProduct(user.id, id),
    listStockMovements(user.id, { productId: id, limit: 50 }),
    listLinkedCoupangItems(user.id, id),
    props.searchParams.then(firstValues),
  ]);
  if (!product) notFound();
  const forecast = (await getForecasts(user.id, [product])).get(product.id);

  const info: [string, React.ReactNode][] = [
    ["내부 SKU", <span key="sku" className="font-mono">{product.sku}</span>],
    ["옵션명", product.option_name ?? "-"],
    ["판매 상태", <ProductStatusBadge key="st" status={product.status} />],
    ["안전 재고", `${formatNumber(product.safety_stock)}개`],
    ["리드타임", `${product.lead_time_days}일`],
    ["판매가", formatKRW(product.sale_price)],
    ["매입 단가", formatKRW(product.unit_cost)],
    ["등록일", formatDateTime(product.created_at)],
  ];

  return (
    <div className="space-y-6">
      <div>
        <Link href="/products" className="mb-3 inline-flex items-center gap-1 text-sm font-medium text-navy-500 hover:text-navy-800">
          <ChevronLeft className="h-4 w-4" aria-hidden />
          상품 목록
        </Link>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-navy-900">{product.name}</h1>
            {product.option_name && <p className="text-navy-500">{product.option_name}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <ButtonLink href={`/products/${product.id}/edit`} variant="secondary">
              <Pencil className="h-4 w-4" aria-hidden />
              수정
            </ButtonLink>
            <DeleteProductButton action={deleteProductAction.bind(null, product.id)} productName={product.name} />
          </div>
        </div>
      </div>

      {sp.notice && NOTICES[sp.notice] && <Alert tone="success">{NOTICES[sp.notice]}</Alert>}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="재고 현황">
            <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
              <div>
                <p className="text-sm text-navy-500">현재 재고</p>
                <p className="text-3xl font-bold tabular-nums text-navy-900">{formatNumber(product.current_stock)}<span className="ml-1 text-base font-medium text-navy-500">개</span></p>
              </div>
              <div className="pb-1">
                <StockBadge state={product.stock_state} />
              </div>
            </div>
            {product.current_stock < 0 && (
              <p className="mt-3 text-sm text-red-700">재고가 음수입니다. 실사 후 &lsquo;실사 재고로 맞추기&rsquo;로 바로잡아 주세요.</p>
            )}
            {forecast && (
              <div className="mt-5 border-t border-navy-100 pt-4">
                <div className="mb-3 flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-navy-700">판매 예측</h3>
                  <ForecastBadge status={forecast.status} />
                </div>
                <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                  {[
                    ["30일 판매량", fmtUnits(forecast.sales30d)],
                    ["하루 평균", fmtDaily(forecast)],
                    ["품절까지", fmtCover(forecast)],
                    ["추천 발주량", fmtUnits(forecast.recommendedQty)],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-navy-500">{k}</dt>
                      <dd className="font-semibold tabular-nums text-navy-900">{v}</dd>
                    </div>
                  ))}
                </dl>
                {forecast.status === "insufficient_data" || forecast.sales30d === null ? (
                  <p className="mt-3 text-xs text-navy-500">
                    {forecast.sales30d === null
                      ? "주문 데이터가 없어 예측할 수 없습니다. 쿠팡 연동에서 주문을 불러와 주세요."
                      : "판매 기록이 14일 미만이거나 최근 30일 판매가 없어 예측하지 않습니다."}
                  </p>
                ) : (
                  <p className="mt-3 text-xs text-navy-500">
                    발주점 {fmtUnits(forecast.reorderPoint)} (재고가 이 수량 이하이면 발주 필요) · 목표 재고 {fmtUnits(forecast.targetStock)}
                  </p>
                )}
              </div>
            )}
          </Card>

          <Card title="재고 변동 기록">
            <MovementList movements={movements} />
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="재고 조정">
            <StockAdjustForm action={adjustStockAction.bind(null, product.id)} currentStock={product.current_stock} />
          </Card>

          <Card title="상품 정보">
            <dl className="grid grid-cols-[100px_1fr] gap-x-3 gap-y-2.5 text-sm">
              {info.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-navy-500">{k}</dt>
                  <dd className="text-navy-900">{v}</dd>
                </div>
              ))}
            </dl>
          </Card>

          <Card title="쿠팡 연결">
            {coupangItems.length === 0 ? (
              <p className="text-sm text-navy-500">
                연결된 쿠팡 옵션이 없습니다.{" "}
                <Link href="/integrations?link=unlinked" className="font-medium text-brand-700 hover:underline">
                  쿠팡 연동
                </Link>
                에서 옵션 ID(vendorItemId) 기준으로 연결할 수 있습니다.
              </p>
            ) : (
              <ul className="space-y-2 text-sm">
                {coupangItems.map((c) => (
                  <li key={c.id} className="rounded-lg border border-navy-100 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono">{c.vendor_item_id}</span>
                      {c.data_source === "mock" && <Badge tone="amber">테스트 데이터</Badge>}
                    </div>
                    <p className="text-navy-500">
                      {c.item_name ?? "-"}
                      {c.option_name ? ` · ${c.option_name}` : ""}
                    </p>
                    <Link href={`/integrations/items/${c.id}`} className="text-xs font-medium text-brand-700 hover:underline">
                      연결 관리
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
