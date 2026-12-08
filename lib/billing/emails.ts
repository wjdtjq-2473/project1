import { escapeHtml } from "@/lib/notifications/stock-alert";
import { kstDay } from "./policy";

/*
 * Billing e-mails (pure builders). The trial notice states what the law asks
 * to be told before a free trial turns paid (docs/PHASE8_NOTES.md §3):
 * date, price before/after, payment method, and how to cancel.
 */

type Mail = { subject: string; text: string; html: string };

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
export function kstDateLabel(d: Date): string {
  const [y, m, day] = kstDay(d).split("-").map(Number);
  return `${y}년 ${m}월 ${day}일`;
}

function render(title: string, lines: string[], link: { url: string; label: string }, testMode: boolean): Mail {
  const testLine = testMode ? "※ 테스트 결제 모드입니다. 실제로 청구되지 않습니다." : "";
  const text = [...lines, "", `${link.label}: ${link.url}`, testLine].join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const html =
    `<div style="font-family:sans-serif;color:#111827"><h2 style="margin:0 0 12px">${escapeHtml(title)}</h2>` +
    lines.map((l) => (l === "" ? "" : `<p style="margin:0 0 8px">${escapeHtml(l)}</p>`)).join("") +
    `<p style="margin:16px 0"><a href="${escapeHtml(link.url)}" style="background:#2563eb;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">${escapeHtml(link.label)}</a></p>` +
    (testMode ? `<p style="color:#b45309;font-size:12px">${escapeHtml(testLine)}</p>` : "") +
    `</div>`;
  return { subject: `[StockPilot] ${title}`, text, html };
}

export function buildTrialNoticeEmail(
  p: { trialEndsAt: Date; planName: string; amount: number; hasCard: boolean; cardLabel: string | null; testMode: boolean },
  siteUrl: string,
): Mail {
  const date = kstDateLabel(p.trialEndsAt);
  return render(
    "무료 체험 종료 안내 및 유료 전환 동의 요청",
    [
      `무료 체험이 ${date}에 끝납니다.`,
      p.hasCard
        ? `계속 이용하시려면 유료 전환에 동의해 주세요. 동의하지 않으면 결제하지 않으며, 체험이 끝난 뒤에는 '보기만 가능' 상태가 됩니다(데이터는 보관됩니다).`
        : `계속 이용하시려면 카드를 등록하고 유료 전환에 동의해 주세요. 하지 않으면 결제하지 않으며, 체험이 끝난 뒤에는 '보기만 가능' 상태가 됩니다(데이터는 보관됩니다).`,
      "",
      `· 전환 일시: ${date}`,
      `· 금액: 체험 기간 0원 → ${p.planName} 월 ${won(p.amount)} (매월 같은 날 결제)`,
      p.hasCard ? `· 결제 수단: 등록하신 카드${p.cardLabel ? ` (${p.cardLabel})` : ""}` : "· 결제 수단: 아직 등록된 카드가 없습니다. '구독 및 결제' 화면에서 등록해 주세요.",
      `· 해지 방법: '구독 및 결제' 화면의 '구독 해지' 버튼 한 번으로 언제든 해지할 수 있습니다. 해지하면 다음 결제가 일어나지 않습니다.`,
    ],
    { url: `${siteUrl}/billing`, label: p.hasCard ? "유료 전환 동의하기" : "카드 등록하고 동의하기" },
    p.testMode,
  );
}

export function buildPaymentSucceededEmail(
  p: { planName: string; amount: number; periodEnd: Date; orderId: string; testMode: boolean },
  siteUrl: string,
): Mail {
  return render(
    "결제가 완료되었습니다",
    [
      `${p.planName} 요금제 ${won(p.amount)}이 결제되었습니다.`,
      `이용 기간: ${kstDateLabel(p.periodEnd)}까지 (다음 결제일 같은 날)`,
      `주문번호: ${p.orderId}`,
    ],
    { url: `${siteUrl}/billing`, label: "결제 내역 보기" },
    p.testMode,
  );
}

export function buildPaymentFailedEmail(
  p: { planName: string; amount: number; reason: string; graceEndsAt: Date; testMode: boolean },
  siteUrl: string,
): Mail {
  return render(
    "결제에 실패했습니다",
    [
      `${p.planName} 요금제 ${won(p.amount)} 결제에 실패했습니다. (사유: ${p.reason})`,
      `${kstDateLabel(p.graceEndsAt)}까지 하루 한 번 다시 시도합니다. 그때까지 결제되지 않으면 '보기만 가능' 상태가 됩니다.`,
      "카드를 바꾸시려면 아래 버튼을 눌러 주세요.",
    ],
    { url: `${siteUrl}/billing`, label: "카드 변경하기" },
    p.testMode,
  );
}

export function buildExpiredEmail(p: { reason: "no_consent" | "payment_failed" | "no_card" | "canceled"; testMode: boolean }, siteUrl: string): Mail {
  const why = {
    no_consent: "무료 체험이 끝났고 유료 전환 동의가 없어 결제하지 않았습니다.",
    payment_failed: "7일 동안 결제에 성공하지 못했습니다.",
    no_card: "체험이 끝났지만 등록된 카드가 없어 결제하지 않았습니다.",
    canceled: "구독 해지가 완료되었습니다.",
  }[p.reason];
  return render(
    p.reason === "canceled" ? "구독이 해지되었습니다" : "이용이 일시 중지되었습니다",
    [why, "지금부터는 '보기만 가능' 상태입니다. 등록한 데이터는 그대로 보관됩니다.", "언제든 다시 구독하면 바로 모든 기능을 쓸 수 있습니다."],
    { url: `${siteUrl}/billing`, label: "다시 구독하기" },
    p.testMode,
  );
}
