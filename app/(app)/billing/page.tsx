import type { Metadata } from "next";
import { Check, CreditCard, FlaskConical, Minus } from "lucide-react";
import type { ReactNode } from "react";
import { ActionButton } from "@/components/integrations/action-button";
import { Alert } from "@/components/ui/alert";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button-link";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { getMyBilling } from "@/lib/billing/access";
import { kstDateLabel } from "@/lib/billing/emails";
import { addDays, daysLeft, GRACE_DAYS, NOTICE_DAYS_BEFORE, STATUS_LABELS } from "@/lib/billing/policy";
import { billingTestToolsEnabled } from "@/lib/billing/service";
import { listPublicPlans } from "@/lib/data/account";
import { listMyPayments } from "@/lib/data/billing";
import { countProducts } from "@/lib/data/products";
import { getPaymentMode } from "@/lib/env.server";
import { formatDateTime, formatKRW, formatNumber } from "@/lib/format";
import { formatProductLimit } from "@/lib/plans";
import { firstValues } from "@/lib/search-params";
import {
  cancelAction,
  changePlanAction,
  consentAction,
  passOneDayAction,
  resumeAction,
  runBillingNowAction,
  skipToNextEventAction,
} from "./actions";

export const metadata: Metadata = { title: "구독 및 결제" };

const FEATURE_LABELS: [string, string][] = [
  ["coupang_sync", "쿠팡 상품·주문 불러오기"],
  ["auto_sync", "자동 동기화"],
  ["reorder_recommendations", "발주 추천"],
  ["csv_export", "발주 목록 CSV 내려받기"],
];

const STATUS_TONES: Record<string, BadgeTone> = {
  incomplete: "gray",
  trialing: "blue",
  active: "green",
  past_due: "red",
  expired: "red",
  canceled: "gray",
};

const PAYMENT_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  paid: { label: "결제 완료", tone: "green" },
  failed: { label: "실패", tone: "red" },
  pending: { label: "확인 중", tone: "amber" },
};

const NOTICES: Record<string, string> = {
  card_changed: "카드를 등록했습니다. 아직 결제되지 않았습니다.",
  consented: "유료 전환에 동의했습니다. 체험이 끝나는 날 아래 금액이 결제됩니다.",
  reactivated: "결제가 완료되어 다시 모든 기능을 쓸 수 있습니다.",
  cancel_scheduled: "해지가 예약되었습니다. 남은 기간은 그대로 쓸 수 있고, 그 뒤로는 결제되지 않습니다.",
  canceled: "구독을 해지했습니다. 지금부터는 보기만 가능하며, 데이터는 보관됩니다.",
  resumed: "해지 예약을 취소했습니다.",
  plan_changed: "요금제를 바꿨습니다.",
  plan_changed_reconsent: "요금제를 바꿨습니다. 금액이 달라져 유료 전환 동의를 다시 받아야 합니다.",
  plan_scheduled: "요금제 변경을 예약했습니다. 다음 결제일부터 새 요금제로 바뀝니다.",
  plan_unscheduled: "요금제 변경 예약을 취소했습니다.",
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:gap-4">
      <dt className="w-40 shrink-0 text-sm text-navy-500">{label}</dt>
      <dd className="text-sm text-navy-900">{children}</dd>
    </div>
  );
}

export default async function BillingPage({ searchParams }: PageProps<"/billing">) {
  const user = await requireUser("/billing");
  const { notice } = firstValues(await searchParams);
  const [billing, plans, count, payments] = await Promise.all([
    getMyBilling(user.id),
    listPublicPlans(),
    countProducts(user.id),
    listMyPayments(user.id),
  ]);
  if (!billing) return <Alert tone="error">구독 정보를 불러오지 못했습니다.</Alert>;

  const now = new Date();
  const b = billing;
  const plan = plans.find((p) => p.id === b.plan_id);
  const pendingPlan = plans.find((p) => p.id === b.pending_plan_id);
  const nextPlan = pendingPlan ?? plan;
  const trialEnd = b.trial_ends_at ? new Date(b.trial_ends_at) : null;
  const consentValid = Boolean(b.consented_at && nextPlan && b.consent_plan_id === nextPlan.id && b.consent_amount === nextPlan.price_krw);
  const readOnly = b.access === "read_only";
  const testTools = billingTestToolsEnabled();

  return (
    <div>
      <PageHeader title="구독 및 결제" description={<>요금제, 결제 카드, 결제 내역을 관리합니다. 상품 {formatNumber(count)} / {formatProductLimit(plan?.max_products)} 사용 중</>} />

      <div className="mb-6 space-y-3">
        <Alert tone="info">
          <strong>테스트 결제 모드</strong>입니다({getPaymentMode() === "mock" ? "가상 결제" : "토스페이먼츠 테스트"}). 결제가 &apos;완료&apos;로 보여도 실제로 청구되지 않습니다. 사업자 등록 전이라 실제 결제는 아직 열려 있지 않습니다.
        </Alert>
        {notice && NOTICES[notice] && <Alert tone="success">{NOTICES[notice]}</Alert>}
      </div>

      {/* ── Current subscription ─────────────────────────────── */}
      <section className="mb-8 max-w-3xl rounded-xl border border-navy-100 bg-white p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-bold">내 구독</h2>
          <Badge tone={STATUS_TONES[b.status] ?? "gray"}>{STATUS_LABELS[b.status] ?? b.status}</Badge>
          {b.cancel_at_period_end && <Badge tone="amber">해지 예약됨</Badge>}
        </div>

        <dl className="mt-3 divide-y divide-navy-50">
          <Row label="요금제">
            {plan ? `${plan.name} · 월 ${formatKRW(plan.price_krw)}` : b.plan_id}
            {pendingPlan && <span className="ml-2 text-amber-700">→ 다음 결제일부터 {pendingPlan.name}</span>}
          </Row>

          {b.status === "trialing" && trialEnd && (
            <>
              <Row label="무료 체험">
                {kstDateLabel(trialEnd)}까지 ({daysLeft(trialEnd, now)}일 남음)
              </Row>
              <Row label="체험 후 결제">
                {b.cancel_at_period_end ? (
                  "해지 예약됨 — 결제되지 않습니다."
                ) : consentValid ? (
                  <span className="text-emerald-700">
                    동의함 · {kstDateLabel(trialEnd)}에 {nextPlan!.name} 월 {formatKRW(nextPlan!.price_krw)} 결제
                  </span>
                ) : !b.card_number_masked ? (
                  <span>
                    카드 미등록 · 계속 쓰시려면 체험이 끝나기 전에 카드를 등록하고 유료 전환에 동의해 주세요. 하지 않으면 결제되지 않고 체험 종료 후 보기만 가능합니다.
                    {now < addDays(trialEnd, -NOTICE_DAYS_BEFORE) && ` (종료 ${NOTICE_DAYS_BEFORE}일 전에 안내 메일을 보냅니다)`}
                  </span>
                ) : (
                  <span>
                    아직 동의하지 않음 · 동의하지 않으면 결제되지 않고 체험 종료 후 보기만 가능합니다.
                    {now < addDays(trialEnd, -NOTICE_DAYS_BEFORE) && ` (종료 ${NOTICE_DAYS_BEFORE}일 전에 안내 메일을 보냅니다)`}
                  </span>
                )}
              </Row>
            </>
          )}

          {(b.status === "active" || b.status === "past_due") && (
            <Row label={b.cancel_at_period_end ? "이용 종료일" : "다음 결제"}>
              {b.next_billing_at
                ? b.cancel_at_period_end
                  ? `${kstDateLabel(new Date(b.next_billing_at))}까지 이용 · 이후 결제되지 않음`
                  : `${kstDateLabel(new Date(b.next_billing_at))} · ${nextPlan ? `${nextPlan.name} ${formatKRW(nextPlan.price_krw)}` : ""}`
                : "-"}
            </Row>
          )}

          {b.status === "past_due" && b.past_due_since && (
            <Row label="결제 실패">
              <span className="text-red-700">
                {kstDateLabel(addDays(new Date(b.past_due_since), GRACE_DAYS))}까지 하루 한 번 다시 시도합니다. 그때까지 안 되면 보기만 가능해집니다.
              </span>
            </Row>
          )}

          {readOnly && (
            <Row label="이용 상태">
              <span className="text-red-700">보기만 가능 · 데이터는 그대로 보관되어 있습니다.</span>
            </Row>
          )}

          <Row label="결제 카드">
            <span className="inline-flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-navy-500" aria-hidden />
              {b.card_number_masked ?? "등록된 카드 없음"}
              {b.payment_mode && <Badge tone="amber">{b.payment_mode === "mock" ? "가상 카드" : "토스 테스트"}</Badge>}
            </span>
          </Row>
        </dl>

        <div className="mt-4 flex flex-wrap items-start gap-3 border-t border-navy-50 pt-4">
          {b.status === "trialing" && !b.cancel_at_period_end && !b.card_number_masked && <ButtonLink href="/setup/card">카드 등록 (결제되지 않습니다)</ButtonLink>}
          {b.status === "trialing" && !b.cancel_at_period_end && !consentValid && nextPlan && b.card_number_masked && (
            <ActionButton action={consentAction} pendingText="처리 중…" variant="primary">
              유료 전환에 동의 ({nextPlan.name} 월 {formatKRW(nextPlan.price_krw)})
            </ActionButton>
          )}
          {readOnly && nextPlan && b.card_number_masked && (
            <ActionButton action={consentAction} pendingText="결제 중…" variant="primary">
              동의하고 다시 시작 (지금 {formatKRW(nextPlan.price_krw)} 결제)
            </ActionButton>
          )}
          {readOnly && !b.card_number_masked && <ButtonLink href="/setup/card">카드 등록하고 다시 시작</ButtonLink>}
          {(b.card_number_masked || (b.status !== "trialing" && !readOnly)) && (
            <ButtonLink href="/setup/card" variant="secondary">
              {b.card_number_masked ? "카드 변경" : "카드 등록"}
            </ButtonLink>
          )}
          {b.cancel_at_period_end && (b.status === "trialing" || b.status === "active") && (
            <ActionButton action={resumeAction} pendingText="처리 중…">
              해지 예약 취소
            </ActionButton>
          )}
          {!b.cancel_at_period_end && (b.status === "trialing" || b.status === "active" || b.status === "past_due") && (
            <ActionButton
              action={cancelAction}
              pendingText="해지 중…"
              variant="danger"
              confirmText={
                b.status === "past_due"
                  ? "해지하면 지금부터 보기만 가능해집니다. 데이터는 보관됩니다."
                  : "해지해도 남은 기간은 그대로 쓸 수 있고, 이후로는 결제되지 않습니다."
              }
            >
              구독 해지
            </ActionButton>
          )}
        </div>
      </section>

      {/* ── Plans ─────────────────────────────────────────────── */}
      <h2 className="mb-1 text-lg font-bold">요금제</h2>
      <p className="mb-3 text-sm text-navy-500">
        {b.status === "trialing" ? "체험 중에는 바로 바뀝니다(금액이 달라지면 유료 전환 동의를 다시 받습니다)." : "이용 중에는 다음 결제일부터 바뀝니다."} 두 요금제의 기능은 같고, 등록할 수 있는 상품 수만 다릅니다.
      </p>
      <div className="mb-8 grid max-w-3xl gap-4 md:grid-cols-2">
        {plans.map((p) => {
          const current = b.plan_id === p.id;
          const tooMany = p.max_products !== null && count > p.max_products;
          return (
            <div key={p.id} className={`rounded-xl border bg-white p-5 ${current ? "border-brand-500 ring-2 ring-brand-500/20" : "border-navy-100"}`}>
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">{p.name}</h3>
                {current && <Badge tone="blue">현재 요금제</Badge>}
                {!current && b.pending_plan_id === p.id && <Badge tone="amber">다음 결제일부터</Badge>}
              </div>
              <p className="mt-2 text-2xl font-bold">
                {formatKRW(p.price_krw)}
                <span className="text-sm font-medium text-navy-500"> / 월</span>
              </p>
              <ul className="mt-4 space-y-2 text-sm">
                <li className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-emerald-600" aria-hidden />
                  {p.max_products === null ? "상품 무제한 등록" : `상품 최대 ${formatProductLimit(p.max_products)}`}
                </li>
                {FEATURE_LABELS.map(([key, label]) => (
                  <li key={key} className={`flex items-center gap-2 ${p.features[key] ? "" : "text-navy-200"}`}>
                    {p.features[key] ? <Check className="h-4 w-4 text-emerald-600" aria-hidden /> : <Minus className="h-4 w-4" aria-hidden />}
                    {label}
                  </li>
                ))}
              </ul>
              {(!current || b.pending_plan_id) && (
                <div className="mt-4">
                  {tooMany ? (
                    <p className="text-xs text-navy-500">상품이 {formatProductLimit(p.max_products)}를 넘어 선택할 수 없습니다.</p>
                  ) : (
                    <ActionButton action={changePlanAction.bind(null, p.id)} pendingText="변경 중…">
                      {current ? "변경 예약 취소" : `${p.name}${/[aeiouy]$/i.test(p.name) ? "로" : "으로"} 변경`}
                    </ActionButton>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* ── Payment history ───────────────────────────────────── */}
      <h2 className="mb-3 text-lg font-bold">결제 내역</h2>
      {payments.length === 0 ? (
        <p className="mb-8 text-sm text-navy-500">아직 결제 내역이 없습니다.</p>
      ) : (
        <div className="mb-8 max-w-3xl overflow-x-auto rounded-xl border border-navy-100 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-navy-50 text-left text-navy-700">
              <tr>
                <th className="px-4 py-2 font-medium">시도 시각</th>
                <th className="px-4 py-2 font-medium">요금제</th>
                <th className="px-4 py-2 text-right font-medium">금액</th>
                <th className="px-4 py-2 font-medium">상태</th>
                <th className="px-4 py-2 font-medium">이용 기간</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-navy-50">
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-2 tabular-nums">{formatDateTime(p.created_at)}</td>
                  <td className="px-4 py-2">{plans.find((x) => x.id === p.plan_id)?.name ?? p.plan_id}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatKRW(p.amount)}</td>
                  <td className="px-4 py-2">
                    <span className="inline-flex flex-wrap items-center gap-1">
                      <Badge tone={PAYMENT_STATUS[p.status].tone}>{PAYMENT_STATUS[p.status].label}</Badge>
                      <Badge tone="amber">테스트</Badge>
                      {p.error_code && <span className="text-xs text-navy-500">{p.error_code}</span>}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-xs text-navy-700">
                    {p.period_start && p.period_end ? `${kstDateLabel(new Date(p.period_start))} ~ ${kstDateLabel(new Date(p.period_end))}` : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Test tools ────────────────────────────────────────── */}
      {testTools && (
        <section className="max-w-3xl rounded-xl border border-dashed border-amber-300 bg-amber-50/50 p-5">
          <h2 className="flex items-center gap-2 text-base font-bold text-amber-900">
            <FlaskConical className="h-4 w-4" aria-hidden /> 결제 테스트 도구 (테스트 모드 전용)
          </h2>
          <p className="mt-1 text-sm text-amber-900/80">
            하루 한 번 서버가 하는 일(안내 메일, 결제, 재시도, 종료)을 지금 바로 실행합니다. &apos;건너뛰기&apos;는 이 계정의 결제 날짜만 앞당깁니다.
          </p>
          <div className="mt-3 flex flex-wrap items-start gap-3">
            <ActionButton action={runBillingNowAction} pendingText="처리 중…">
              지금 결제 처리 실행
            </ActionButton>
            <ActionButton action={passOneDayAction} pendingText="처리 중…">
              하루 지나게 하기
            </ActionButton>
            <ActionButton action={skipToNextEventAction} pendingText="처리 중…">
              다음 일정으로 건너뛰기
            </ActionButton>
          </div>
        </section>
      )}
    </div>
  );
}
