import type { Metadata } from "next";
import Link from "next/link";
import { PackageSearch } from "lucide-react";
import {
  connectAction,
  disconnectAction,
  purgeTestDataAction,
  resumeAutoSyncAction,
  runAutoSyncNowAction,
  setAutoSyncAction,
  syncOrdersAction,
  syncProductsAction,
  testConnectionAction,
} from "@/app/(app)/integrations/actions";
import { ActionButton } from "@/components/integrations/action-button";
import { ConnectionForm } from "@/components/integrations/connection-form";
import { KeyExpiryAlert, keyExpiryText } from "@/components/integrations/key-expiry";
import { CoupangItemTable } from "@/components/integrations/coupang-item-table";
import { PurgeTestDataForm } from "@/components/integrations/purge-test-data-form";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button-link";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { requireUser } from "@/lib/auth/session";
import { MOCK_VENDOR_API_ERROR, MOCK_VENDOR_AUTH_ERROR } from "@/lib/coupang/mock";
import { isLiveBetaEnabled } from "@/lib/coupang/provider";
import {
  COUPANG_ITEM_PAGE_SIZE,
  countCoupangItems,
  getMyIntegration,
  listCoupangItems,
  listRecentSyncLogs,
} from "@/lib/data/integrations";
import { getCoupangMode, isIntegrationConfigured } from "@/lib/env.server";
import { formatDateTime, formatNumber } from "@/lib/format";
import { AUTO_SYNC_MAX_FAILURES } from "@/lib/integrations/auto-sync-policy";
import { INTEGRATION_STATUS, SYNC_STATUS, SYNC_TRIGGER_LABELS } from "@/lib/integrations/types";
import { PURGE_CONFIRM_WORD } from "@/lib/integrations/validation";
import { buildQuery, firstValues } from "@/lib/search-params";

export const metadata: Metadata = { title: "쿠팡 연동" };

const NOTICES: Record<string, string> = {
  linked: "쿠팡 옵션을 내 상품과 연결했습니다.",
  disconnected: "쿠팡 연결을 해제했습니다. 저장된 키는 삭제되었습니다.",
};
const LINK_FILTERS = [
  { value: "all", label: "전체" },
  { value: "unlinked", label: "미연결" },
  { value: "linked", label: "연결됨" },
] as const;

export default async function IntegrationsPage(props: PageProps<"/integrations">) {
  const user = await requireUser("/integrations");
  const sp = firstValues(await props.searchParams);
  const link = (LINK_FILTERS.find((f) => f.value === sp.link)?.value ?? "all") as "all" | "unlinked" | "linked";
  const page = Math.max(1, Math.min(10_000, Number.parseInt(sp.page ?? "1", 10) || 1));

  const mode = getCoupangMode();
  const configured = isIntegrationConfigured();
  const [integration, { items, total }, counts, logs] = await Promise.all([
    getMyIntegration(user.id),
    listCoupangItems(user.id, mode, { page, link }),
    countCoupangItems(user.id, mode),
    listRecentSyncLogs(user.id, 8),
  ]);

  const status = integration?.status ?? "disconnected";
  const statusInfo = INTEGRATION_STATUS[status];
  const hasSavedKeys = status !== "disconnected";
  // Sync is allowed after a (usually temporary) API error as well.
  const connected = status === "connected" || status === "api_error";

  return (
    <div className="space-y-6">
      <PageHeader
        title="쿠팡 연동"
        description="쿠팡 판매자 계정을 연결하고, 쿠팡 옵션을 내 상품과 연결합니다."
        actions={mode === "mock" ? <Badge tone="amber">테스트(Mock) 모드</Badge> : <Badge tone="blue">실제 연동 모드</Badge>}
      />

      {sp.notice && NOTICES[sp.notice] && <Alert tone="success">{NOTICES[sp.notice]}</Alert>}

      {mode === "mock" && (
        <Alert tone="info">
          <p className="font-semibold">지금은 테스트(Mock) 모드입니다.</p>
          <p>
            실제 쿠팡 서버에 접속하지 않습니다. 아무 값이나 입력해도 연결되며, 아래 쿠팡 상품은 모두 <strong>테스트 데이터</strong>입니다.
            오류 화면을 보고 싶다면 Vendor ID에 <code className="font-mono">{MOCK_VENDOR_AUTH_ERROR}</code>(인증 오류) 또는{" "}
            <code className="font-mono">{MOCK_VENDOR_API_ERROR}</code>(API 오류)를 입력해 보세요.
          </p>
        </Alert>
      )}

      {mode === "live" && (
        <Alert tone={isLiveBetaEnabled() ? "info" : "error"}>
          <p className="font-semibold">실제 쿠팡 연동 모드 · 검증 전(베타)</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            <li>쿠팡 공식 문서대로 만들었지만, 실제 판매자 계정으로는 아직 확인하지 못했습니다(쿠팡은 테스트 환경을 제공하지 않습니다).</li>
            <li>상품·주문·취소·반품 정보를 <strong>읽기만</strong> 합니다. 쿠팡의 재고·가격·판매 상태·주문 처리는 절대 바꾸지 않습니다.</li>
            <li>
              쿠팡은 <strong>등록된 IP에서 온 요청만</strong> 받습니다. 이 서버의 IP가 WING의 API 연동 정보에 등록되어 있지 않으면 &lsquo;등록되지 않은
              IP&rsquo; 오류가 납니다.
            </li>
            <li>API 키는 180일마다 만료됩니다.</li>
            {!isLiveBetaEnabled() && (
              <li>
                지금은 꺼져 있습니다. 서버 설정에 <code className="font-mono">COUPANG_LIVE_BETA=true</code>를 넣어야 사용할 수 있습니다.
              </li>
            )}
          </ul>
        </Alert>
      )}

      {hasSavedKeys && <KeyExpiryAlert expiresAt={integration?.key_expires_at ?? null} estimated={integration?.key_expiry_estimated ?? false} />}

      {!configured && (
        <Alert tone="error">
          <p className="font-semibold">서버 설정이 필요합니다.</p>
          <p>
            쿠팡 연동을 사용하려면 서버의 <code className="font-mono">.env.local</code>에 <code className="font-mono">SUPABASE_SECRET_KEY</code>와{" "}
            <code className="font-mono">CREDENTIALS_ENCRYPTION_KEY</code>가 있어야 합니다. 설정 방법은 docs/SUPABASE_SETUP.md를 참고해 주세요.
          </p>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="연결 정보" className="lg:col-span-2">
          <dl className="mb-5 grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 text-sm">
            <dt className="text-navy-500">연결 상태</dt>
            <dd>
              <Badge tone={statusInfo.tone}>{statusInfo.label}</Badge>
            </dd>
            <dt className="text-navy-500">마지막 확인</dt>
            <dd className="text-navy-900">{formatDateTime(integration?.last_tested_at)}</dd>
            {hasSavedKeys && (
              <>
                <dt className="text-navy-500">키 만료일</dt>
                <dd className="text-navy-900">{keyExpiryText(integration?.key_expires_at ?? null, integration?.key_expiry_estimated ?? false)}</dd>
              </>
            )}
            {integration?.last_error && (
              <>
                <dt className="text-navy-500">오류 내용</dt>
                <dd className="text-red-700">{integration.last_error}</dd>
              </>
            )}
          </dl>
          <ConnectionForm
            action={connectAction}
            vendorId={integration?.vendor_id ?? null}
            hasSavedKeys={hasSavedKeys}
            disabled={!configured}
            keyExpiresAt={integration && !integration.key_expiry_estimated ? integration.key_expires_at : null}
          />
          <p className="mt-4 text-xs text-navy-500">
            입력한 키는 서버에서 암호화되어 저장되며, 이 화면을 포함해 브라우저로 다시 보내지 않습니다. 쿠팡의 판매 재고는 절대 변경하지 않습니다.
          </p>
        </Card>

        <Card title="연결 관리">
          <div className="space-y-4">
            <div className="space-y-1">
              <ActionButton action={testConnectionAction} pendingText="확인 중…" disabled={!configured || !hasSavedKeys}>
                연결 테스트
              </ActionButton>
              <p className="text-xs text-navy-500">저장된 키로 다시 연결을 확인합니다.</p>
            </div>
            {hasSavedKeys && (
              <div className="space-y-1 border-t border-navy-100 pt-4">
                <ActionButton
                  action={disconnectAction}
                  pendingText="해제 중…"
                  variant="danger"
                  confirmText="연결을 해제하면 저장된 키가 삭제됩니다. 불러온 쿠팡 상품과 상품 연결은 그대로 남습니다."
                  disabled={!configured}
                >
                  연결 해제
                </ActionButton>
              </div>
            )}
          </div>
        </Card>
      </div>

      <Card title="동기화">
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-3">
            <p className="text-sm text-navy-700">
              쿠팡에 등록된 옵션 목록을 불러옵니다. 내 상품과의 연결은 직접 선택해야 하며, 상품명이 같아도 자동으로 연결하지 않습니다.
            </p>
            <p className="text-sm text-navy-500">마지막 동기화: {formatDateTime(integration?.last_synced_at)}</p>
            <div className="flex flex-wrap gap-2">
              <ActionButton action={syncProductsAction} pendingText="불러오는 중…" variant="primary" disabled={!configured || !connected}>
                1. 상품 불러오기
              </ActionButton>
              <ActionButton action={syncOrdersAction} pendingText="불러오는 중…" variant="primary" disabled={!configured || !connected}>
                2. 주문 불러오기
              </ActionButton>
            </div>
            <p className="text-xs text-navy-500">
              주문은 최근 30일치를 불러오고, 연결된 상품의 재고에 한 번만 반영합니다. 상품을 등록하기 전에 들어온 주문은 재고에서 빼지 않고 판매량 통계에만 씁니다.
            </p>
            {!connected && <p className="text-xs text-navy-500">연결 상태가 &lsquo;연결 성공&rsquo;일 때 사용할 수 있습니다.</p>}
            {counts.unlinked > 0 && (
              <div className="rounded-lg border border-brand-500/30 bg-brand-50 p-3 text-sm">
                <p className="text-navy-800">
                  아직 내 상품과 연결 안 된 쿠팡 옵션이 <strong>{formatNumber(counts.unlinked)}개</strong> 있어요.
                </p>
                <ButtonLink href="/integrations/bulk" className="mt-2">
                  3. 상품 한 번에 만들기
                </ButtonLink>
              </div>
            )}
          </div>
          <div className="lg:col-span-2">
            <h3 className="mb-2 text-sm font-semibold text-navy-500">최근 동기화 기록</h3>
            {logs.length === 0 ? (
              <p className="text-sm text-navy-500">아직 기록이 없습니다.</p>
            ) : (
              <ul className="divide-y divide-navy-100 text-sm">
                {logs.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="flex items-center gap-2">
                      <Badge tone={SYNC_STATUS[l.status].tone}>{SYNC_STATUS[l.status].label}</Badge>
                      <span className="text-navy-700">{l.job_type === "products" ? "상품" : "주문"} 동기화</span>
                      <span className="text-xs text-navy-500">
                        {SYNC_TRIGGER_LABELS[l.trigger_source]}
                        {l.attempt > 1 ? ` (${l.attempt}번째 시도)` : ""}
                      </span>
                      {l.status === "success" && <span className="text-navy-500">{formatNumber(l.items_processed)}건</span>}
                    </span>
                    <span className="text-navy-500">{formatDateTime(l.started_at)}</span>
                    {l.error_message && <p className="w-full text-red-700">{l.error_message}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Card>

      <Card title="자동 동기화">
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-2 text-sm lg:col-span-2">
            <p className="flex flex-wrap items-center gap-2">
              <span className="text-navy-500">상태</span>
              {!integration || !hasSavedKeys ? (
                <Badge tone="gray">연결 후 사용 가능</Badge>
              ) : integration.auto_sync_paused_at ? (
                <Badge tone="red">일시 중지됨</Badge>
              ) : integration.auto_sync ? (
                <Badge tone="green">켜짐</Badge>
              ) : (
                <Badge tone="gray">꺼짐</Badge>
              )}
            </p>
            {integration?.auto_sync_paused_at && (
              <Alert tone="error">
                자동 동기화가 {AUTO_SYNC_MAX_FAILURES}번 연속 실패해 {formatDateTime(integration.auto_sync_paused_at)}에 일시 중지되었습니다.
                아래 동기화 기록에서 오류 내용을 확인하고, 연결 테스트가 성공하면 &lsquo;다시 시작&rsquo;을 눌러 주세요.
              </Alert>
            )}
            {integration && !integration.auto_sync_paused_at && integration.auto_sync_failures > 0 && (
              <p className="text-amber-800">
                최근 자동 동기화가 {integration.auto_sync_failures}번 연속 실패했습니다. 다음 실행 때 다시 시도하며, {AUTO_SYNC_MAX_FAILURES}번 연속 실패하면
                일시 중지됩니다.
              </p>
            )}
            <dl className="grid grid-cols-[150px_1fr] gap-x-3 gap-y-1">
              <dt className="text-navy-500">마지막 자동 주문 동기화</dt>
              <dd>{formatDateTime(integration?.last_order_synced_at)}</dd>
              <dt className="text-navy-500">마지막 자동 상품 동기화</dt>
              <dd>{formatDateTime(integration?.last_product_synced_at)}</dd>
            </dl>
            <p className="text-xs text-navy-500">
              켜 두면 주문은 1시간마다, 상품은 하루에 한 번 자동으로 불러옵니다. 실패하면 다음 실행 때 다시 시도합니다.
              <strong className="font-semibold"> 자동 실행 일정(스케줄러)은 배포 단계(PHASE 8)에서 연결되며, 지금은 아래 테스트 버튼으로만 실행됩니다.</strong>
            </p>
          </div>
          <div className="space-y-3">
            {integration && hasSavedKeys && (
              <>
                {integration.auto_sync_paused_at ? (
                  <ActionButton action={resumeAutoSyncAction} pendingText="처리 중…" variant="primary" disabled={!configured}>
                    다시 시작
                  </ActionButton>
                ) : integration.auto_sync ? (
                  <ActionButton action={setAutoSyncAction.bind(null, false)} pendingText="처리 중…" disabled={!configured}>
                    자동 동기화 끄기
                  </ActionButton>
                ) : (
                  <ActionButton action={setAutoSyncAction.bind(null, true)} pendingText="처리 중…" variant="primary" disabled={!configured}>
                    자동 동기화 켜기
                  </ActionButton>
                )}
                <div className="space-y-1 border-t border-navy-100 pt-3">
                  <ActionButton
                    action={runAutoSyncNowAction}
                    pendingText="실행 중…"
                    disabled={!configured || !connected || !integration.auto_sync || Boolean(integration.auto_sync_paused_at)}
                  >
                    지금 자동 동기화 실행(테스트)
                  </ActionButton>
                  <p className="text-xs text-navy-500">자동 실행과 똑같이 상품 → 주문 순서로 불러오고, 실패 횟수도 셉니다.</p>
                </div>
              </>
            )}
          </div>
        </div>
      </Card>

      <Card
        title="쿠팡 상품 (옵션)"
        actions={
          <span className="text-sm text-navy-500">
            전체 {formatNumber(counts.total)}개 · 미연결 {formatNumber(counts.unlinked)}개
          </span>
        }
      >
        <nav className="mb-4 flex flex-wrap gap-2" aria-label="연결 상태 필터">
          {LINK_FILTERS.map((f) => (
            <Link
              key={f.value}
              href={`/integrations${buildQuery({ link: f.value })}`}
              aria-current={link === f.value ? "page" : undefined}
              className={`rounded-full px-3 py-1 text-sm font-medium ${
                link === f.value ? "bg-navy-900 text-white" : "border border-navy-200 bg-white text-navy-700 hover:bg-navy-50"
              }`}
            >
              {f.label}
            </Link>
          ))}
        </nav>
        {items.length === 0 ? (
          <EmptyState
            icon={<PackageSearch className="h-10 w-10" aria-hidden />}
            title={counts.total === 0 ? "불러온 쿠팡 상품이 없습니다" : "조건에 맞는 쿠팡 상품이 없습니다"}
            description={counts.total === 0 ? "쿠팡을 연결한 뒤 '상품 불러오기'를 눌러 주세요." : undefined}
          />
        ) : (
          <>
            <CoupangItemTable items={items} />
            <Pagination
              page={page}
              pageSize={COUPANG_ITEM_PAGE_SIZE}
              total={total}
              hrefFor={(p) => `/integrations${buildQuery({ link, page: p })}`}
            />
          </>
        )}
      </Card>
      {mode === "mock" && (
        <Card title="테스트 데이터 정리">
          <div className="space-y-3 text-sm text-navy-700">
            <p>
              테스트(Mock) 모드에서 불러온 <strong>테스트 주문</strong>과 <strong>테스트 쿠팡 옵션</strong>을 모두 지웁니다. 테스트 주문 때문에 바뀐 재고는
              테스트 전으로 되돌리고, 그 내용은 재고 변동 기록에 &lsquo;테스트 데이터 정리&rsquo;로 남깁니다.
            </p>
            <p>내가 등록한 상품, 직접 조정한 재고, 쿠팡 연결 정보는 그대로 남습니다. 지운 데이터는 되돌릴 수 없습니다.</p>
            <PurgeTestDataForm action={purgeTestDataAction} confirmWord={PURGE_CONFIRM_WORD} />
          </div>
        </Card>
      )}
    </div>
  );
}
