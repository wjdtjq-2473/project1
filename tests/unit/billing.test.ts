import { describe, expect, it } from "vitest";
import { buildExpiredEmail, buildPaymentFailedEmail, buildTrialNoticeEmail, kstDateLabel } from "@/lib/billing/emails";
import {
  accessOf,
  addDays,
  addMonthsKst,
  type BillingState,
  decide,
  kstDay,
  orderIdFor,
} from "@/lib/billing/policy";
import { createMockProvider, mockAuthKey, newCustomerKey } from "@/lib/billing/provider";
import { CHARGE_TIMEOUT_MS, createTossProvider, type FetchFn } from "@/lib/billing/toss";

const prices: Record<string, number> = { basic: 9900, pro: 19900 };
const priceOf = (id: string) => prices[id] ?? -1;
const T0 = new Date("2027-01-01T03:00:00Z");

function state(over: Partial<BillingState> = {}): BillingState {
  return {
    status: "trialing",
    plan_id: "basic",
    has_card: true,
    trial_ends_at: addDays(T0, 30),
    trial_notice_sent_at: null,
    consented_at: null,
    consent_plan_id: null,
    consent_amount: null,
    next_billing_at: null,
    cancel_at_period_end: false,
    pending_plan_id: null,
    past_due_since: null,
    last_payment_attempt_at: null,
    ...over,
  };
}
const consented = { consented_at: T0, consent_plan_id: "basic", consent_amount: 9900 };

describe("accessOf", () => {
  it("maps statuses to access levels", () => {
    expect(accessOf("incomplete")).toBe("needs_card");
    expect(accessOf(null)).toBe("needs_card");
    expect(accessOf("trialing")).toBe("full");
    expect(accessOf("active")).toBe("full");
    expect(accessOf("past_due")).toBe("full");
    expect(accessOf("expired")).toBe("read_only");
    expect(accessOf("canceled")).toBe("read_only");
  });
});

describe("dates", () => {
  it("adds months on the same KST day, clamped to the month end", () => {
    // 2027-01-31 10:00 KST → 2027-02-28 10:00 KST
    const jan31 = new Date("2027-01-31T01:00:00Z");
    expect(addMonthsKst(jan31, 1).toISOString()).toBe("2027-02-28T01:00:00.000Z");
    // KST date differs from the UTC date: 2027-03-31 08:00 KST is 2027-03-30 23:00 UTC
    const mar31kst = new Date("2027-03-30T23:00:00Z");
    expect(kstDay(mar31kst)).toBe("2027-03-31");
    expect(kstDay(addMonthsKst(mar31kst, 1))).toBe("2027-04-30");
    expect(addMonthsKst(new Date("2027-12-15T00:00:00Z"), 1).toISOString()).toBe("2028-01-15T00:00:00.000Z");
  });
  it("labels dates in Korean, in KST", () => {
    expect(kstDateLabel(new Date("2027-03-30T23:00:00Z"))).toBe("2027년 3월 31일");
  });
});

describe("orderIdFor", () => {
  it("fits Toss rules (6–64 chars, [A-Za-z0-9_=-]) and is deterministic", () => {
    const id = orderIdFor("0b9c6f3e-1111-2222-3333-444455556666", T0, 3);
    expect(id).toMatch(/^[A-Za-z0-9_=-]{6,64}$/);
    expect(id).toBe(orderIdFor("0b9c6f3e-1111-2222-3333-444455556666", T0, 3));
    expect(id).not.toBe(orderIdFor("0b9c6f3e-1111-2222-3333-444455556666", T0, 4));
  });
});

describe("decide: trial", () => {
  it("does nothing early in the trial", () => {
    expect(decide(state(), addDays(T0, 10), priceOf).kind).toBe("none");
  });
  it("trial without a card (8-3): notice 7 days before, then expires without charging", () => {
    const noCard = state({ has_card: false });
    expect(decide(noCard, addDays(T0, 22), priceOf).kind).toBe("none");
    expect(decide(noCard, addDays(T0, 23), priceOf).kind).toBe("send_trial_notice");
    expect(decide({ ...noCard, trial_notice_sent_at: addDays(T0, 23) }, addDays(T0, 30), priceOf)).toEqual({ kind: "expire", reason: "no_card" });
  });
  it("sends the notice 7 days before the end, once", () => {
    expect(decide(state(), addDays(T0, 23), priceOf).kind).toBe("send_trial_notice");
    expect(decide(state({ trial_notice_sent_at: addDays(T0, 23) }), addDays(T0, 24), priceOf).kind).toBe("none");
  });
  it("charges at the end only with consent for the same plan and amount", () => {
    expect(decide(state(consented), addDays(T0, 30), priceOf)).toEqual({ kind: "charge", planId: "basic", dueAt: addDays(T0, 30) });
    expect(decide(state(), addDays(T0, 30), priceOf)).toEqual({ kind: "expire", reason: "no_consent" });
    // consented to Basic, then switched to Pro: the old consent does not cover the new price
    expect(decide(state({ ...consented, plan_id: "pro" }), addDays(T0, 30), priceOf)).toEqual({ kind: "expire", reason: "no_consent" });
  });
  it("ends a canceled trial without charging", () => {
    expect(decide(state({ ...consented, cancel_at_period_end: true }), addDays(T0, 31), priceOf).kind).toBe("end_canceled");
  });
});

describe("decide: paid", () => {
  const due = addDays(T0, 30);
  it("charges on the billing date, with the pending plan", () => {
    const s = state({ status: "active", next_billing_at: due, pending_plan_id: "pro" });
    expect(decide(s, addDays(due, -1), priceOf).kind).toBe("none");
    expect(decide(s, due, priceOf)).toEqual({ kind: "charge", planId: "pro", dueAt: due });
  });
  it("ends at the period end when canceled", () => {
    expect(decide(state({ status: "active", next_billing_at: due, cancel_at_period_end: true }), due, priceOf).kind).toBe("end_canceled");
  });
  it("retries a failed payment at most every 20 hours, for 7 days", () => {
    const s = state({ status: "past_due", next_billing_at: due, past_due_since: due, last_payment_attempt_at: due });
    expect(decide(s, new Date(due.getTime() + 3_600_000), priceOf).kind).toBe("none");
    expect(decide(s, addDays(due, 1), priceOf).kind).toBe("charge");
    expect(decide(s, addDays(due, 7), priceOf)).toEqual({ kind: "expire", reason: "payment_failed" });
  });
  it("never acts on read-only or incomplete subscriptions", () => {
    for (const status of ["incomplete", "expired", "canceled"] as const) {
      expect(decide(state({ status, next_billing_at: due }), addDays(due, 5), priceOf).kind).toBe("none");
    }
  });
});

describe("mock provider", () => {
  it("issues a key and charges by test card", async () => {
    const p = createMockProvider();
    const ok = await p.issueBillingKey(mockAuthKey("ok"), newCustomerKey());
    const fail = await p.issueBillingKey(mockAuthKey("fail"), newCustomerKey());
    expect(ok.ok && fail.ok).toBe(true);
    if (!ok.ok || !fail.ok) return;
    const req = { customerKey: "x", amount: 9900, orderId: "SP-test-1", orderName: "t" };
    expect((await p.charge({ ...req, billingKey: ok.billingKey })).outcome).toBe("paid");
    expect((await p.charge({ ...req, billingKey: fail.billingKey })).outcome).toBe("failed");
    expect((await p.issueBillingKey("anything", "x")).ok).toBe(false);
  });
  it("makes customer keys of valid length", () => {
    const k = newCustomerKey();
    expect(k.length).toBeGreaterThanOrEqual(22);
    expect(k.length).toBeLessThanOrEqual(255);
    expect(k).not.toBe(newCustomerKey());
  });
});

describe("Toss provider (fake network)", () => {
  type Call = { url: string; init: RequestInit };
  function fake(status: number, body: unknown, calls: Call[] = []): FetchFn {
    return async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    };
  }
  const req = { billingKey: "bk/1", customerKey: "ck_x", amount: 9900, orderId: "SP-a-1", orderName: "StockPilot Basic" };

  it("sends Basic auth of 'secret:' and the documented issue body", async () => {
    const calls: Call[] = [];
    const p = createTossProvider("test_sk_abc", fake(200, { billingKey: "BK", card: { number: "4330****1234", issuerCode: "71" } }, calls));
    const r = await p.issueBillingKey("auth1", "ck_x");
    expect(r).toEqual({ ok: true, billingKey: "BK", cardNumberMasked: "4330****1234", cardIssuerCode: "71" });
    expect(calls[0].url).toBe("https://api.tosspayments.com/v1/billing/authorizations/issue");
    const h = calls[0].init.headers as Record<string, string>;
    expect(h.Authorization).toBe(`Basic ${Buffer.from("test_sk_abc:").toString("base64")}`);
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ authKey: "auth1", customerKey: "ck_x" });
  });

  it("charges with Idempotency-Key = orderId and checks status and amount", async () => {
    const calls: Call[] = [];
    const p = createTossProvider("test_sk_abc", fake(200, { paymentKey: "pk", status: "DONE", totalAmount: 9900, approvedAt: "2027-01-31T10:00:00+09:00" }, calls));
    const r = await p.charge(req);
    expect(r.outcome).toBe("paid");
    expect(calls[0].url).toBe("https://api.tosspayments.com/v1/billing/bk%2F1");
    expect((calls[0].init.headers as Record<string, string>)["Idempotency-Key"]).toBe("SP-a-1");
    expect(CHARGE_TIMEOUT_MS).toBeGreaterThanOrEqual(60_000);

    const wrongAmount = createTossProvider("test_sk_abc", fake(200, { paymentKey: "pk", status: "DONE", totalAmount: 1 }));
    expect((await wrongAmount.charge(req)).outcome).toBe("unknown");
  });

  it("maps errors: declined → failed, 5xx / duplicate / network → unknown", async () => {
    const declined = createTossProvider("k", fake(403, { code: "REJECT_CARD_COMPANY", message: "거절" }));
    expect(await declined.charge(req)).toEqual({ outcome: "failed", code: "REJECT_CARD_COMPANY", message: "거절" });
    expect((await createTossProvider("k", fake(500, { code: "FAILED_INTERNAL_SYSTEM_PROCESSING" })).charge(req)).outcome).toBe("unknown");
    expect((await createTossProvider("k", fake(400, { code: "DUPLICATED_ORDER_ID" })).charge(req)).outcome).toBe("unknown");
    const down = createTossProvider("k", async () => {
      throw new Error("network");
    });
    expect((await down.charge(req)).outcome).toBe("unknown");
  });

  it("order lookup: only 404 NOT_FOUND_PAYMENT means 'not found'", async () => {
    expect(await createTossProvider("k", fake(404, { code: "NOT_FOUND_PAYMENT" })).lookupOrder("o")).toEqual({ found: false });
    expect(await createTossProvider("k", fake(404, { code: "OTHER" })).lookupOrder("o")).toEqual({ error: true });
    expect(await createTossProvider("k", fake(200, { status: "DONE", paymentKey: "pk", totalAmount: 9900 })).lookupOrder("o")).toEqual({
      found: true,
      paid: true,
      paymentKey: "pk",
      amount: 9900,
    });
  });
});

describe("billing e-mails", () => {
  it("trial notice states date, price, method and how to cancel", () => {
    const m = buildTrialNoticeEmail({ trialEndsAt: new Date("2027-01-31T01:00:00Z"), planName: "Basic", amount: 9900, hasCard: true, cardLabel: "9999-00**-****-1234", testMode: true }, "https://x.test");
    expect(m.text).toContain("2027년 1월 31일");
    expect(m.text).toContain("9,900원");
    expect(m.text).toContain("9999-00**-****-1234");
    expect(m.text).toContain("구독 해지");
    expect(m.text).toContain("동의하지 않으면 결제하지 않으며");
    expect(m.text).toContain("실제로 청구되지 않습니다");
    expect(m.subject).not.toContain("\n");
  });
  it("trial notice without a card asks for the card and consent", () => {
    const m = buildTrialNoticeEmail({ trialEndsAt: new Date("2027-01-31T01:00:00Z"), planName: "Basic", amount: 9900, hasCard: false, cardLabel: null, testMode: true }, "https://x.test");
    expect(m.text).toContain("카드를 등록하고 유료 전환에 동의해 주세요");
    expect(m.text).toContain("아직 등록된 카드가 없습니다");
    expect(m.text).toContain("카드 등록하고 동의하기");
  });
  it("escapes HTML in provider messages", () => {
    const m = buildPaymentFailedEmail({ planName: "Basic", amount: 9900, reason: "<b>x</b>", graceEndsAt: T0, testMode: false }, "https://x.test");
    expect(m.html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(m.text).not.toContain("실제로 청구되지 않습니다");
  });
  it("expired mail says data is kept", () => {
    expect(buildExpiredEmail({ reason: "no_consent", testMode: true }, "https://x.test").text).toContain("데이터는 그대로 보관");
  });
});
