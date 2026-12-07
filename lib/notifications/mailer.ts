import type { EmailMode } from "@/lib/env.server";

/*
 * Sending e-mail. Two modes:
 *   mock   - nothing leaves the server (the caller keeps the mail in the outbox)
 *   resend - official Resend SDK; see docs/RESEND_NOTES.md
 * Error messages never contain the API key or the mail body.
 */

export type OutgoingMail = { from: string; to: string; subject: string; html: string; text: string; idempotencyKey: string };

export type SendResult = { ok: true; providerId: string } | { ok: false; errorCode: string };

export type Mailer = { mode: EmailMode; send(mail: OutgoingMail): Promise<SendResult> };

/** Shape of the SDK's resend.emails.send(): `{ data, error }`. */
export type ResendSendFn = (
  payload: { from: string; to: string[]; subject: string; html: string; text: string },
  options: { idempotencyKey: string },
) => Promise<{ data: { id: string } | null; error: { name: string; statusCode: number | null } | null }>;

/** Errors worth one more try: rate limit (not quota) and server errors. */
function retryable(err: { name: string; statusCode: number | null }): boolean {
  if (err.name === "daily_quota_exceeded" || err.name === "monthly_quota_exceeded") return false;
  if (err.name === "rate_limit_exceeded" || err.statusCode === 429) return true;
  return err.statusCode === null || err.statusCode >= 500;
}

export function createResendMailer(
  sendFn: ResendSendFn,
  opts: { maxAttempts?: number; sleep?: (ms: number) => Promise<void> } = {},
): Mailer {
  const maxAttempts = opts.maxAttempts ?? 2;
  const sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  return {
    mode: "resend",
    async send(mail) {
      let lastCode = "unknown";
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        let res: Awaited<ReturnType<ResendSendFn>>;
        try {
          // Same idempotency key on retry: Resend sends at most once (24h).
          res = await sendFn(
            { from: mail.from, to: [mail.to], subject: mail.subject, html: mail.html, text: mail.text },
            { idempotencyKey: mail.idempotencyKey },
          );
        } catch {
          lastCode = "network_error";
          if (attempt < maxAttempts) await sleep(1000 * attempt);
          continue;
        }
        if (res.data?.id && !res.error) return { ok: true, providerId: res.data.id };
        const err = res.error ?? { name: "unknown", statusCode: null };
        lastCode = /^[a-z_]{1,40}$/.test(err.name) ? err.name : "unknown";
        if (!retryable(err) || attempt >= maxAttempts) break;
        await sleep(1000 * attempt);
      }
      return { ok: false, errorCode: lastCode };
    },
  };
}

export function createMockMailer(): Mailer {
  return {
    mode: "mock",
    async send(mail) {
      return { ok: true, providerId: `mock-${mail.idempotencyKey}` };
    },
  };
}

export const EMAIL_ERROR_MESSAGES: Record<string, string> = {
  not_configured: "RESEND_API_KEY가 설정되지 않아 보내지 못했습니다.",
  validation_error: "Resend가 요청을 거절했습니다. 도메인을 인증하지 않았다면 Resend 가입 이메일로만 보낼 수 있습니다.",
  invalid_from_address: "보내는 주소(EMAIL_FROM)가 올바르지 않습니다.",
  invalid_api_key: "Resend API 키가 올바르지 않습니다.",
  missing_api_key: "Resend API 키가 없습니다.",
  restricted_api_key: "이 Resend API 키로는 메일을 보낼 수 없습니다.",
  daily_quota_exceeded: "Resend 하루 발송 한도를 넘었습니다. (무료: 하루 100통)",
  monthly_quota_exceeded: "Resend 한 달 발송 한도를 넘었습니다.",
  rate_limit_exceeded: "짧은 시간에 너무 많이 보내 잠시 막혔습니다.",
  network_error: "Resend에 연결하지 못했습니다.",
};

export function emailErrorMessage(code: string | null): string {
  return (code && EMAIL_ERROR_MESSAGES[code]) || "메일을 보내지 못했습니다. 잠시 후 다시 시도해 주세요.";
}
