import { randomBytes } from "node:crypto";

/*
 * Payment provider interface + the mock provider (default, no keys).
 * The Toss test provider lives in ./toss.ts. Both run on the server only.
 */

export type IssueResult =
  | { ok: true; billingKey: string; cardNumberMasked: string | null; cardIssuerCode: string | null }
  | { ok: false; code: string; message: string };

export type ChargeRequest = {
  billingKey: string;
  customerKey: string;
  amount: number;
  orderId: string;
  orderName: string;
  customerEmail?: string;
};

/**
 * "unknown": no clear answer (timeout, network error). The payment may or may
 * not have gone through; it must be checked later with lookupOrder().
 */
export type ChargeResult =
  | { outcome: "paid"; paymentKey: string; approvedAt: Date | null }
  | { outcome: "failed"; code: string; message: string }
  | { outcome: "unknown" };

export type LookupResult = { found: true; paid: boolean; paymentKey: string | null; amount: number | null } | { found: false } | { error: true };

export interface PaymentProvider {
  mode: "mock" | "toss_test";
  issueBillingKey(authKey: string, customerKey: string): Promise<IssueResult>;
  charge(req: ChargeRequest): Promise<ChargeResult>;
  lookupOrder(orderId: string): Promise<LookupResult>;
  deleteBillingKey(billingKey: string): Promise<{ ok: boolean }>;
}

/** Random customerKey for Toss: 22–255 chars, not guessable (base64url of 24 bytes = 32 chars). */
export function newCustomerKey(): string {
  return `ck_${randomBytes(24).toString("base64url")}`;
}

// ---------------------------------------------------------------------
// Mock provider. The test card page sends authKey "mock_auth_<card>_<random>".
//   card "ok"   → every charge succeeds
//   card "fail" → every charge is declined (to try the retry flow)
// ---------------------------------------------------------------------
export const MOCK_CARDS = {
  ok: { label: "정상 테스트 카드", last4: "1234" },
  fail: { label: "결제 실패 테스트 카드", last4: "9999" },
} as const;
export type MockCard = keyof typeof MOCK_CARDS;

export function mockAuthKey(card: MockCard): string {
  return `mock_auth_${card}_${randomBytes(8).toString("hex")}`;
}

export function createMockProvider(): PaymentProvider {
  const paidOrders = new Map<string, string>();
  return {
    mode: "mock",
    async issueBillingKey(authKey) {
      const m = /^mock_auth_(ok|fail)_[0-9a-f]{16}$/.exec(authKey);
      if (!m) return { ok: false, code: "MOCK_INVALID_AUTH_KEY", message: "테스트 카드 정보가 올바르지 않습니다." };
      const card = m[1] as MockCard;
      return {
        ok: true,
        billingKey: `mock_bk_${card}_${randomBytes(12).toString("hex")}`,
        cardNumberMasked: `9999-00**-****-${MOCK_CARDS[card].last4}`,
        cardIssuerCode: "TEST",
      };
    },
    async charge(req) {
      if (req.billingKey.startsWith("mock_bk_ok_")) {
        const paymentKey = `mock_pay_${randomBytes(12).toString("hex")}`;
        paidOrders.set(req.orderId, paymentKey);
        return { outcome: "paid", paymentKey, approvedAt: new Date() };
      }
      return { outcome: "failed", code: "MOCK_CARD_DECLINED", message: "테스트 카드가 결제를 거절했습니다." };
    },
    async lookupOrder(orderId) {
      const key = paidOrders.get(orderId);
      return key ? { found: true, paid: true, paymentKey: key, amount: null } : { found: false };
    },
    async deleteBillingKey() {
      return { ok: true };
    },
  };
}
