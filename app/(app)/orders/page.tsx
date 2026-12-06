import type { Metadata } from "next";
import Link from "next/link";
import { Receipt } from "lucide-react";
import { syncOrdersAction } from "@/app/(app)/integrations/actions";
import { confirmReturnRestockAction } from "@/app/(app)/orders/actions";
import { ActionButton } from "@/components/integrations/action-button";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button-link";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { requireUser } from "@/lib/auth/session";
import { getMyIntegration } from "@/lib/data/integrations";
import { listOrderLines, ORDER_PAGE_SIZE, type OrderListQuery } from "@/lib/data/orders";
import { isIntegrationConfigured } from "@/lib/env.server";
import { formatDateTime, formatNumber } from "@/lib/format";
import { ORDER_STATUS, stockEffect } from "@/lib/orders/types";
import { buildQuery, firstValues } from "@/lib/search-params";

export const metadata: Metadata = { title: "주문 내역" };

const DAYS = [7, 30, 90] as const;
const STATUSES = [
  { value: "all", label: "전체" },
  { value: "active", label: "정상 주문" },
  { value: "canceled", label: "취소" },
  { value: "return", label: "반품" },
] as const;

function parseQuery(sp: Record<string, string | undefined>): OrderListQuery {
  const days = DAYS.find((d) => String(d) === sp.days) ?? 30;
  const status = STATUSES.find((s) => s.value === sp.status)?.value ?? "all";
  const link = sp.link === "unlinked" ? "unlinked" : "all";
  const page = Math.max(1, Math.min(10_000, Number.parseInt(sp.page ?? "1", 10) || 1));
  return { days, status, link, page };
}

function Chip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`rounded-full px-3 py-1 text-sm font-medium ${
        active ? "bg-navy-900 text-white" : "border border-navy-200 bg-white text-navy-700 hover:bg-navy-50"
      }`}
    >
      {children}
    </Link>
  );
}

export default async function OrdersPage(props: PageProps<"/orders">) {
  const user = await requireUser("/orders");
  const query = parseQuery(firstValues(await props.searchParams));
  const [{ rows, total }, integration] = await Promise.all([listOrderLines(user.id, query), getMyIntegration(user.id)]);
  const connected = (integration?.status === "connected" || integration?.status === "api_error") && isIntegrationConfigured();
  const href = (patch: Partial<OrderListQuery>) => `/orders${buildQuery({ ...query, days: query.days === 30 ? undefined : query.days, ...patch, page: patch.page ?? 1 })}`;

  return (
    <div className="space-y-5">
      <PageHeader
        title="주문 내역"
        description="쿠팡 주문을 옵션 단위로 보여 줍니다. 구매자 개인정보는 저장하지 않습니다."
        actions={integration?.mode === "mock" ? <Badge tone="amber">테스트(Mock) 모드</Badge> : undefined}
      />

      <div className="flex flex-col gap-3 rounded-xl border border-navy-100 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-sm text-navy-700">
          <p>
            최근 30일 주문을 불러와 연결된 상품의 재고에 반영합니다. 같은 주문은 한 번만 반영되며, 쿠팡의 판매 재고는 바꾸지 않습니다.
          </p>
          <p className="mt-1 text-xs text-navy-500">
            반품 완료 주문은 자동으로 재입고하지 않습니다. 상품 상태를 확인한 뒤 &lsquo;재입고 확인&rsquo;을 눌러 주세요.
          </p>
        </div>
        {connected ? (
          <div className="shrink-0">
            <ActionButton action={syncOrdersAction} pendingText="불러오는 중…" variant="primary">
              주문 불러오기
            </ActionButton>
          </div>
        ) : (
          <ButtonLink href="/integrations" variant="secondary" className="shrink-0">
            쿠팡 연결하기
          </ButtonLink>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2" aria-label="주문 필터">
        {DAYS.map((d) => (
          <Chip key={d} href={href({ days: d })} active={query.days === d}>
            최근 {d}일
          </Chip>
        ))}
        <span className="mx-1 h-5 w-px bg-navy-200" aria-hidden />
        {STATUSES.map((s) => (
          <Chip key={s.value} href={href({ status: s.value })} active={query.status === s.value}>
            {s.label}
          </Chip>
        ))}
        <span className="mx-1 h-5 w-px bg-navy-200" aria-hidden />
        <Chip href={href({ link: query.link === "unlinked" ? "all" : "unlinked" })} active={query.link === "unlinked"}>
          미연결 옵션만
        </Chip>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={<Receipt className="h-10 w-10" aria-hidden />}
          title="표시할 주문이 없습니다"
          description={connected ? "'주문 불러오기'를 눌러 주문을 가져와 주세요." : "먼저 쿠팡 연동에서 계정을 연결해 주세요."}
        />
      ) : (
        <>
          <p className="text-sm text-navy-500">{formatNumber(total)}건</p>
          <div className="overflow-x-auto rounded-xl border border-navy-100 bg-white">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="bg-navy-50 text-left text-xs font-semibold text-navy-500">
                <tr>
                  <th scope="col" className="px-4 py-3">주문일시</th>
                  <th scope="col" className="px-3 py-3">쿠팡 상품 / 옵션</th>
                  <th scope="col" className="px-3 py-3 text-right">수량</th>
                  <th scope="col" className="px-3 py-3">주문 상태</th>
                  <th scope="col" className="px-3 py-3">내 상품</th>
                  <th scope="col" className="px-3 py-3">재고 반영</th>
                  <th scope="col" className="px-4 py-3">
                    <span className="sr-only">처리</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-navy-100">
                {rows.map((l) => {
                  const st = ORDER_STATUS[l.status];
                  const effect = stockEffect(l);
                  return (
                    <tr key={l.id} data-line-id={l.id} className="align-top">
                      <td className="px-4 py-3">
                        <p className="tabular-nums text-navy-900">{formatDateTime(l.ordered_at)}</p>
                        <p className="font-mono text-xs text-navy-500">{l.orders?.external_order_id}</p>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-navy-900">{l.coupang_items?.item_name ?? l.vendor_item_id}</span>
                          {l.orders?.data_source === "mock" && <Badge tone="amber">테스트 데이터</Badge>}
                        </div>
                        {l.coupang_items?.option_name && <p className="text-xs text-navy-500">{l.coupang_items.option_name}</p>}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {formatNumber(l.quantity)}
                        {l.canceled_quantity > 0 && l.status !== "canceled" && (
                          <span className="block text-xs text-navy-500">취소 {formatNumber(l.canceled_quantity)}</span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </td>
                      <td className="px-3 py-3">
                        {l.products ? (
                          <Link href={`/products/${l.products.id}`} className="text-brand-700 hover:underline">
                            {l.products.name}
                            {l.products.option_name ? ` (${l.products.option_name})` : ""}
                          </Link>
                        ) : (
                          <span className="text-navy-500">-</span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <Badge tone={effect.tone}>{effect.label}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        {l.status === "returned" && l.product_id && (
                          // Stays mounted after success (disabled) so its result message remains visible.
                          <ActionButton
                            action={confirmReturnRestockAction.bind(null, l.id)}
                            pendingText="처리 중…"
                            disabled={l.return_restocked}
                            confirmText={`수량 ${l.quantity - l.canceled_quantity}개를 재고에 다시 더할까요? 판매 가능한 상태인지 확인해 주세요.`}
                          >
                            {l.return_restocked ? "재입고 완료" : "재입고 확인"}
                          </ActionButton>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination page={query.page} pageSize={ORDER_PAGE_SIZE} total={total} hrefFor={(page) => href({ page })} />
        </>
      )}

      {query.link === "unlinked" && rows.length > 0 && (
        <Alert tone="info">
          미연결 옵션의 주문은 재고에 반영되지 않습니다. <Link href="/integrations?link=unlinked" className="font-semibold underline">쿠팡 연동</Link>에서 옵션을 내 상품과 연결하면, 상품 등록 이후의 주문부터 반영됩니다.
        </Alert>
      )}
    </div>
  );
}
