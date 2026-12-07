import type { ChargeRequest, ChargeResult, IssueResult, LookupResult, PaymentProvider } from "./provider";

/*
 * Toss Payments billing API (test keys only; see docs/PHASE8_NOTES.md).
 * Only endpoints confirmed in the official docs are used:
 *   POST   /v1/billing/authorizations/issue   { authKey, customerKey }
 *   POST   /v1/billing/{billingKey}           { amount, customerKey, orderId, orderName, customerEmail? }
 *   GET    /v1/payments/orders/{orderId}
 *   DELETE /v1/billing/{billingKey}
 * Error codes: https://docs.tosspayments.com/reference/error-codes
 * Auth: "Basic base64(secretKey + ':')". The secret key is never logged.
 */

const API = "https://api.tosspayments.com";
/** Docs: billing approval can take up to 60 s; set the timeout to at least 60 s. */
export const CHARGE_TIMEOUT_MS = 65_000;
const DEFAULT_TIMEOUT_MS = 15_000;

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

type TossError = { code?: unknown; message?: unknown };

function errorOf(body: unknown, fallback: string): { code: string; message: string } {
  const b = (body ?? {}) as TossError;
  const code = typeof b.code === "string" ? b.code.slice(0, 60) : fallback;
  const message = typeof b.message === "string" ? b.message.slice(0, 200) : "결제사 요청이 실패했습니다.";
  return { code, message };
}

export function createTossProvider(secretKey: string, fetchFn: FetchFn = fetch): PaymentProvider {
  const auth = `Basic ${Buffer.from(`${secretKey}:`).toString("base64")}`;

  async function call(method: string, path: string, body: unknown, timeoutMs: number, idempotencyKey?: string) {
    const headers: Record<string, string> = { Authorization: auth };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
    const res = await fetchFn(`${API}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, ok: res.ok, json };
  }

  return {
    mode: "toss_test",

    async issueBillingKey(authKey, customerKey): Promise<IssueResult> {
      try {
        const r = await call("POST", "/v1/billing/authorizations/issue", { authKey, customerKey }, DEFAULT_TIMEOUT_MS);
        if (!r.ok) return { ok: false, ...errorOf(r.json, `HTTP_${r.status}`) };
        const b = r.json as { billingKey?: unknown; card?: { number?: unknown; issuerCode?: unknown } };
        if (typeof b?.billingKey !== "string" || b.billingKey === "") return { ok: false, code: "INVALID_RESPONSE", message: "결제사 응답이 올바르지 않습니다." };
        return {
          ok: true,
          billingKey: b.billingKey,
          cardNumberMasked: typeof b.card?.number === "string" ? b.card.number.slice(0, 30) : null,
          cardIssuerCode: typeof b.card?.issuerCode === "string" ? b.card.issuerCode.slice(0, 10) : null,
        };
      } catch {
        return { ok: false, code: "NETWORK_ERROR", message: "결제사에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요." };
      }
    },

    async charge(req: ChargeRequest): Promise<ChargeResult> {
      try {
        const r = await call(
          "POST",
          `/v1/billing/${encodeURIComponent(req.billingKey)}`,
          {
            amount: req.amount,
            customerKey: req.customerKey,
            orderId: req.orderId,
            orderName: req.orderName,
            ...(req.customerEmail ? { customerEmail: req.customerEmail } : {}),
          },
          CHARGE_TIMEOUT_MS,
          req.orderId, // the same attempt always sends the same Idempotency-Key
        );
        if (r.ok) {
          const p = r.json as { paymentKey?: unknown; status?: unknown; approvedAt?: unknown; totalAmount?: unknown };
          if (p?.status === "DONE" && typeof p.paymentKey === "string" && p.totalAmount === req.amount) {
            return { outcome: "paid", paymentKey: p.paymentKey.slice(0, 200), approvedAt: typeof p.approvedAt === "string" ? new Date(p.approvedAt) : null };
          }
          return { outcome: "unknown" }; // answered, but not clearly paid: confirm with lookupOrder()
        }
        if (r.status >= 500) return { outcome: "unknown" };
        const err = errorOf(r.json, `HTTP_${r.status}`);
        // Same orderId sent before (e.g. retry after a timeout): the earlier try may have been paid.
        if (err.code === "DUPLICATED_ORDER_ID") return { outcome: "unknown" };
        return { outcome: "failed", ...err };
      } catch {
        return { outcome: "unknown" }; // timeout / network: the charge may still have happened
      }
    },

    async lookupOrder(orderId): Promise<LookupResult> {
      try {
        const r = await call("GET", `/v1/payments/orders/${encodeURIComponent(orderId)}`, undefined, DEFAULT_TIMEOUT_MS);
        // Error reference: 404 NOT_FOUND_PAYMENT = "존재하지 않는 결제 정보". Anything else is not a clear "no".
        if (r.status === 404 && errorOf(r.json, "").code === "NOT_FOUND_PAYMENT") return { found: false };
        if (!r.ok) return { error: true };
        const p = r.json as { status?: unknown; paymentKey?: unknown; totalAmount?: unknown };
        return {
          found: true,
          paid: p?.status === "DONE",
          paymentKey: typeof p?.paymentKey === "string" ? p.paymentKey.slice(0, 200) : null,
          amount: typeof p?.totalAmount === "number" ? p.totalAmount : null,
        };
      } catch {
        return { error: true };
      }
    },

    async deleteBillingKey(billingKey) {
      try {
        const r = await call("DELETE", `/v1/billing/${encodeURIComponent(billingKey)}`, undefined, DEFAULT_TIMEOUT_MS);
        return { ok: r.ok };
      } catch {
        return { ok: false };
      }
    },
  };
}
