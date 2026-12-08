import Link from "next/link";
import { AlertTriangle, Clock, Eye } from "lucide-react";
import type { MyBilling } from "@/lib/billing/access";
import { kstDateLabel } from "@/lib/billing/emails";
import { addDays, daysLeft, GRACE_DAYS, NOTICE_DAYS_BEFORE } from "@/lib/billing/policy";

const STYLE = {
  warn: "border-amber-300 bg-amber-50 text-amber-900",
  error: "border-red-200 bg-red-50 text-red-800",
  muted: "border-navy-200 bg-navy-50 text-navy-800",
} as const;

function Banner({ tone, icon: Icon, children }: { tone: keyof typeof STYLE; icon: typeof Clock; children: React.ReactNode }) {
  return (
    <div role="status" data-billing-banner className={`mb-5 flex flex-wrap items-center gap-2 rounded-lg border px-4 py-3 text-sm ${STYLE[tone]}`}>
      <Icon className="h-4 w-4 shrink-0" aria-hidden />
      <div className="flex-1">{children}</div>
      <Link href="/billing" className="rounded-md bg-white/70 px-3 py-1.5 font-semibold underline-offset-2 hover:underline">
        구독 및 결제
      </Link>
    </div>
  );
}

/** Status banner shown at the top of every app page (nothing when all is fine). */
export function BillingBanner({ billing, now = new Date() }: { billing: MyBilling; now?: Date }) {
  const b = billing;
  if (b.status === "trialing" && b.trial_ends_at) {
    const end = new Date(b.trial_ends_at);
    const left = daysLeft(end, now);
    if (b.cancel_at_period_end) {
      return <Banner tone="muted" icon={Clock}>해지 예약됨 · 무료 체험이 끝나는 {kstDateLabel(end)}까지 쓸 수 있고, 결제되지 않습니다.</Banner>;
    }
    if (!b.card_number_masked && now >= addDays(end, -NOTICE_DAYS_BEFORE)) {
      return (
        <Banner tone="warn" icon={Clock}>
          무료 체험이 <strong>{left}일</strong> 남았습니다({kstDateLabel(end)} 종료). 계속 쓰시려면 <strong>카드를 등록하고 유료 전환에 동의</strong>해 주세요. 하지 않으면 결제되지 않고 보기만 가능해집니다.
        </Banner>
      );
    }
    if (!b.consented_at && now >= addDays(end, -NOTICE_DAYS_BEFORE)) {
      return (
        <Banner tone="warn" icon={Clock}>
          무료 체험이 <strong>{left}일</strong> 남았습니다({kstDateLabel(end)} 종료). 계속 쓰시려면 <strong>유료 전환에 동의</strong>해 주세요. 동의하지 않으면 결제되지 않고 보기만 가능해집니다.
        </Banner>
      );
    }
    return null;
  }
  if (b.status === "active" && b.cancel_at_period_end && b.next_billing_at) {
    return <Banner tone="muted" icon={Clock}>해지 예약됨 · {kstDateLabel(new Date(b.next_billing_at))}까지 쓸 수 있고, 그 뒤로는 결제되지 않습니다.</Banner>;
  }
  if (b.status === "past_due") {
    const until = b.past_due_since ? addDays(new Date(b.past_due_since), GRACE_DAYS) : null;
    return (
      <Banner tone="error" icon={AlertTriangle}>
        결제에 실패했습니다. {until ? `${kstDateLabel(until)}까지 ` : ""}하루 한 번 다시 시도합니다. 카드를 확인하거나 바꿔 주세요.
      </Banner>
    );
  }
  if (b.access === "read_only") {
    return (
      <Banner tone="error" icon={Eye}>
        지금은 <strong>보기만 가능</strong>합니다({b.status === "canceled" ? "구독 해지됨" : "이용 기간 종료"}). 데이터는 그대로 보관되어 있으며, 다시 구독하면 바로 모든 기능을 쓸 수 있습니다.
      </Banner>
    );
  }
  return null;
}
