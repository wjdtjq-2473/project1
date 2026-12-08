import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { signOutAction } from "@/app/(auth)/actions";
import { TossCardButton } from "@/components/billing/toss-card-button";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { requireUser } from "@/lib/auth/session";
import { getMyBilling } from "@/lib/billing/access";
import { kstDateLabel } from "@/lib/billing/emails";
import { addDays, NOTICE_DAYS_BEFORE, TRIAL_DAYS } from "@/lib/billing/policy";
import { MOCK_CARDS } from "@/lib/billing/provider";
import { startCardRegistration } from "@/lib/billing/service";
import { listPublicPlans } from "@/lib/data/account";
import { getSiteUrl } from "@/lib/env";
import { getPaymentMode, isIntegrationConfigured, isPaymentConfigured } from "@/lib/env.server";
import { formatKRW } from "@/lib/format";
import { registerMockCardAction } from "./actions";

export const metadata: Metadata = { title: "카드 등록" };

const ERRORS: Record<string, string> = {
  REGISTER_FAILED: "카드를 등록하지 못했습니다. 카드 정보를 확인하고 다시 시도해 주세요.",
  MISSING_PARAMS: "카드 등록 결과를 받지 못했습니다. 다시 시도해 주세요.",
  NOT_AVAILABLE: "지금 결제 모드에서는 이 방법으로 카드를 등록할 수 없습니다.",
  PAY_PROCESS_CANCELED: "카드 등록을 취소했습니다.",
};

export default async function CardSetupPage({ searchParams }: PageProps<"/setup/card">) {
  const user = await requireUser("/setup/card");
  const sp = await searchParams;
  const code = typeof sp.code === "string" && /^[A-Z0-9_]{1,60}$/.test(sp.code) ? sp.code : null;

  const [billing, plans] = await Promise.all([getMyBilling(user.id), listPublicPlans()]);
  const firstTime = !billing || billing.access === "needs_card";
  const plan = plans.find((p) => p.id === billing?.plan_id) ?? plans[0];
  const mode = getPaymentMode();
  const configured = isIntegrationConfigured() && isPaymentConfigured();
  const reg = configured ? await startCardRegistration(user.id) : null;
  const trialEnd = addDays(new Date(), TRIAL_DAYS);
  // 8-3: the trial starts at sign-up; this is the first card during the trial.
  const trialFirstCard = billing?.status === "trialing" && !billing.card_number_masked;
  const currentTrialEnd = billing?.trial_ends_at ? new Date(billing.trial_ends_at) : null;

  return (
    <div>
      <h1 className="text-xl font-bold text-navy-900">{firstTime || trialFirstCard || !billing?.card_number_masked ? "결제 카드 등록" : "결제 카드 변경"}</h1>
      <p className="mt-1 text-sm text-navy-700">
        {firstTime
          ? "카드를 등록하면 바로 30일 무료 체험이 시작됩니다. 오늘은 결제되지 않습니다."
          : trialFirstCard
            ? "카드를 등록해도 지금은 결제되지 않습니다. 체험이 끝나는 날, 유료 전환에 동의하신 경우에만 결제됩니다."
            : billing?.card_number_masked
              ? "새 카드를 등록하면 다음 결제부터 새 카드로 결제됩니다. 기존 카드는 삭제됩니다."
              : "카드를 등록한 뒤 '구독 및 결제'에서 다시 시작할 수 있습니다."}
      </p>

      {code && (
        <div className="mt-4">
          <Alert tone="error">
            {ERRORS[code] ?? "카드를 등록하지 못했습니다."} <span className="text-xs">(오류 코드: {code})</span>
          </Alert>
        </div>
      )}

      {firstTime && plan && (
        <div className="mt-5 rounded-xl border border-navy-100 bg-navy-50/60 p-4 text-sm text-navy-800">
          <p className="font-semibold">무료 체험 후 결제 안내</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>오늘부터 {TRIAL_DAYS}일 무료 · 체험 종료일: {kstDateLabel(trialEnd)}</li>
            <li>
              체험 후 금액: {plan.name} 월 {formatKRW(plan.price_krw)} (요금제는 &apos;구독 및 결제&apos;에서 바꿀 수 있습니다)
            </li>
            <li>결제 수단: 지금 등록하는 카드 · 매월 같은 날 자동 결제</li>
            <li>
              체험 종료 {NOTICE_DAYS_BEFORE}일 전에 안내 메일을 보내고, <strong>유료 전환 동의</strong>를 받습니다. 동의하지 않으면 결제하지 않으며 &apos;보기만 가능&apos; 상태가 됩니다(데이터 보관).
            </li>
            <li>해지: &apos;구독 및 결제&apos; 화면의 &apos;구독 해지&apos; 버튼으로 언제든 해지할 수 있습니다.</li>
          </ul>
        </div>
      )}

      {trialFirstCard && plan && currentTrialEnd && (
        <div className="mt-5 rounded-xl border border-navy-100 bg-navy-50/60 p-4 text-sm text-navy-800">
          <p className="font-semibold">결제 안내</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>무료 체험 종료일: {kstDateLabel(currentTrialEnd)}</li>
            <li>
              체험 후 금액: {plan.name} 월 {formatKRW(plan.price_krw)} · 매월 같은 날 자동 결제
            </li>
            <li>
              카드 등록 다음에 <strong>유료 전환 동의</strong>를 따로 누르셔야 결제됩니다. 동의하지 않으면 결제하지 않으며 &apos;보기만 가능&apos; 상태가 됩니다(데이터 보관).
            </li>
            <li>해지: &apos;구독 및 결제&apos; 화면의 &apos;구독 해지&apos; 버튼으로 언제든 해지할 수 있습니다.</li>
          </ul>
        </div>
      )}

      <div className="mt-6">
        {!configured || !reg ? (
          <Alert tone="error">
            결제 설정이 완료되지 않아 카드를 등록할 수 없습니다.{" "}
            {mode === "toss_test" ? "TOSS_CLIENT_KEY / TOSS_SECRET_KEY(테스트 키)를 확인해 주세요." : "SUPABASE_SECRET_KEY / CREDENTIALS_ENCRYPTION_KEY를 확인해 주세요."}
          </Alert>
        ) : reg.mode === "toss_test" && reg.clientKey ? (
          <TossCardButton
            clientKey={reg.clientKey}
            customerKey={reg.customerKey}
            successUrl={`${getSiteUrl()}/setup/card/success`}
            failUrl={`${getSiteUrl()}/setup/card`}
            label={firstTime ? "카드 등록하고 무료 체험 시작" : "새 카드 등록"}
          />
        ) : (
          <form action={registerMockCardAction} className="space-y-3">
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-semibold text-navy-800">가상 테스트 카드 선택 (실제 카드 정보는 입력하지 않습니다)</legend>
              {(Object.keys(MOCK_CARDS) as (keyof typeof MOCK_CARDS)[]).map((k, i) => (
                <label key={k} className="flex cursor-pointer items-center gap-3 rounded-lg border border-navy-100 px-3 py-2.5 text-sm hover:bg-navy-50">
                  <input type="radio" name="card" value={k} defaultChecked={i === 0} />
                  <span>
                    {MOCK_CARDS[k].label} <span className="text-navy-500">(끝자리 {MOCK_CARDS[k].last4})</span>
                    {k === "fail" && <span className="block text-xs text-navy-500">결제 실패 → 재시도 흐름을 시험할 때 사용</span>}
                  </span>
                </label>
              ))}
            </fieldset>
            <SubmitButton className="w-full" pendingText="등록 중…">
              {firstTime ? "카드 등록하고 무료 체험 시작" : "새 카드 등록"}
            </SubmitButton>
          </form>
        )}
      </div>

      <p className="mt-4 flex items-start gap-2 text-xs text-navy-500">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        카드 번호는 StockPilot에 저장되지 않습니다. 결제사가 발급한 결제 키만 암호화해 보관합니다.
      </p>

      <div className="mt-6 flex items-center justify-between border-t border-navy-100 pt-4 text-sm">
        {firstTime ? (
          <span className="text-navy-500">{user.email}</span>
        ) : (
          <Link href="/billing" className="font-medium text-brand-700 hover:underline">
            ← 구독 및 결제로 돌아가기
          </Link>
        )}
        <form action={signOutAction}>
          <button type="submit" className="text-navy-500 hover:text-navy-800 hover:underline">
            로그아웃
          </button>
        </form>
      </div>
    </div>
  );
}
