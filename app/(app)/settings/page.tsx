import type { Metadata } from "next";
import Link from "next/link";
import { ProfileForm } from "@/components/app/profile-form";
import { NotificationForm } from "@/components/settings/notification-form";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { getMyPlan, getMyProfile } from "@/lib/data/account";
import { getMyNotificationSettings, listMyEmailLogs } from "@/lib/data/notifications";
import { getEmailFrom, getEmailMode, getResendApiKey, RESEND_TEST_SENDER } from "@/lib/env.server";
import { formatDateTime } from "@/lib/format";
import { emailErrorMessage } from "@/lib/notifications/mailer";

export const metadata: Metadata = { title: "설정" };

export default async function SettingsPage() {
  const user = await requireUser("/settings");
  const [profile, plan, notify, logs] = await Promise.all([
    getMyProfile(user.id),
    getMyPlan(user.id),
    getMyNotificationSettings(user.id),
    listMyEmailLogs(user.id),
  ]);
  const emailMode = getEmailMode();
  const usingTestSender = getEmailFrom() === RESEND_TEST_SENDER;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">설정</h1>

      <section className="rounded-xl border border-navy-100 bg-white p-5 sm:p-6">
        <h2 className="mb-4 text-lg font-semibold">사업자 프로필</h2>
        <div className="max-w-md">
          <ProfileForm businessName={profile?.business_name ?? ""} contactName={profile?.contact_name ?? ""} />
        </div>
      </section>

      <section id="notifications" className="rounded-xl border border-navy-100 bg-white p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">재고 알림 (이메일)</h2>
          {emailMode === "mock" ? <Badge tone="amber">테스트 모드</Badge> : <Badge tone="blue">실제 발송 (Resend)</Badge>}
        </div>
        <div className="mb-4">
          {emailMode === "mock" ? (
            <Alert tone="info">
              <strong>테스트 모드 — 실제로 발송되지 않음.</strong> 알림 메일은 아래 &lsquo;보낸 메일함(테스트)&rsquo;에만 저장됩니다.
              실제로 보내려면 서버에 EMAIL_MODE=resend와 RESEND_API_KEY를 설정하세요.
            </Alert>
          ) : !getResendApiKey() ? (
            <Alert tone="error">EMAIL_MODE=resend이지만 RESEND_API_KEY가 없어 메일을 보낼 수 없습니다.</Alert>
          ) : usingTestSender ? (
            <Alert tone="info">
              도메인을 인증하지 않아 Resend 테스트 주소로 보냅니다. 이 경우 <strong>Resend에 가입한 본인 이메일로만</strong> 도착합니다.
              고객에게 보내려면 도메인 인증 후 EMAIL_FROM을 설정하세요.
            </Alert>
          ) : null}
        </div>
        <div className="max-w-md">
          <NotificationForm settings={notify} accountEmail={user.email ?? ""} />
        </div>
        <p className="mt-4 text-xs text-navy-500">
          상품 상태가 나빠지는 순간(정상 → 발주 필요 → 재고 부족) 한 번만 보냅니다. 여러 상품이 동시에 바뀌면 메일 1통으로 묶습니다.
          재고가 다시 채워지면 기록이 초기화되어, 다음에 부족해질 때 다시 알려 드립니다.
          판매 급증 알림도 급증이 시작될 때 한 번만 보내고, 판매가 평소 수준으로 돌아간 뒤 다시 늘면 또 알려 드립니다.
        </p>
      </section>

      <section id="outbox" className="rounded-xl border border-navy-100 bg-white p-5 sm:p-6">
        <h2 className="mb-1 text-lg font-semibold">{emailMode === "mock" ? "보낸 메일함(테스트)" : "보낸 메일 기록"}</h2>
        <p className="mb-4 text-xs text-navy-500">최근 20건</p>
        {logs.length === 0 ? (
          <p className="text-sm text-navy-500">아직 보낸 메일이 없습니다.</p>
        ) : (
          <ul className="divide-y divide-navy-100">
            {logs.map((l) => (
              <li key={l.id} data-email-log={l.id} className="py-3">
                <details>
                  <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
                    <span className="text-navy-500">{formatDateTime(l.created_at)}</span>
                    {l.mode === "mock" && <Badge tone="amber">테스트 · 발송 안 됨</Badge>}
                    {l.status === "sent" ? (
                      <Badge tone="green">{l.mode === "mock" ? "저장됨" : "보냄"}</Badge>
                    ) : l.status === "failed" ? (
                      <Badge tone="red">실패</Badge>
                    ) : (
                      <Badge tone="gray">처리 중</Badge>
                    )}
                    <span className="font-medium">{l.subject}</span>
                    <span className="text-navy-500">→ {l.to_email}</span>
                  </summary>
                  {l.status === "failed" && <p className="mt-2 text-sm text-red-700">{emailErrorMessage(l.error_code)}</p>}
                  <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-navy-50 p-3 text-xs text-navy-800">{l.body_text}</pre>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-navy-100 bg-white p-5 sm:p-6">
        <h2 className="mb-4 text-lg font-semibold">계정</h2>
        <dl className="grid max-w-md grid-cols-[110px_1fr] gap-y-3 text-sm">
          <dt className="text-navy-500">이메일</dt>
          <dd className="break-all font-medium">{user.email}</dd>
          <dt className="text-navy-500">요금제</dt>
          <dd className="font-medium">{plan?.name ?? "-"}</dd>
          <dt className="text-navy-500">비밀번호</dt>
          <dd>
            <Link href="/reset-password" className="font-medium text-brand-600 hover:underline">
              비밀번호 변경
            </Link>
          </dd>
        </dl>
      </section>
    </div>
  );
}
