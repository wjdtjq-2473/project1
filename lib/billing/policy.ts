/*
 * Subscription billing rules (pure functions, no I/O).
 * Decisions (docs/PAYMENT_COMPARISON.md, docs/PHASE8_NOTES.md):
 *   - card registered at sign-up, then a 30-day free trial
 *   - 7 days before the trial ends: notice + ask for consent again
 *   - no consent at the end → no charge, read-only
 *   - payment failed → retried once a day for 7 days, then read-only
 *   - plan changes apply from the next billing date
 */

export const TRIAL_DAYS = 30;
export const NOTICE_DAYS_BEFORE = 7;
export const GRACE_DAYS = 7;
/** A failed charge is tried again at most once per this many hours. */
export const RETRY_INTERVAL_HOURS = 20;

const DAY_MS = 86_400_000;
const KST_MS = 9 * 3_600_000;

export type SubscriptionStatus = "incomplete" | "trialing" | "active" | "past_due" | "expired" | "canceled";
export type Access = "needs_card" | "full" | "read_only";

export const STATUS_LABELS: Record<SubscriptionStatus, string> = {
  incomplete: "카드 등록 필요",
  trialing: "무료 체험 중",
  active: "이용 중",
  past_due: "결제 실패 · 재시도 중",
  expired: "이용 중지 (보기만 가능)",
  canceled: "해지됨 (보기만 가능)",
};

export function accessOf(status: string | null | undefined): Access {
  switch (status) {
    case "trialing":
    case "active":
    case "past_due":
      return "full";
    case "expired":
    case "canceled":
      return "read_only";
    default:
      return "needs_card";
  }
}

export const addDays = (d: Date, days: number) => new Date(d.getTime() + days * DAY_MS);

/**
 * Same day of month, n months later, in Korea time (Jan 31 → Feb 28/29).
 * The time of day is kept.
 */
export function addMonthsKst(d: Date, months: number): Date {
  const k = new Date(d.getTime() + KST_MS);
  const y = k.getUTCFullYear();
  const m = k.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const day = Math.min(k.getUTCDate(), lastDay);
  const out = Date.UTC(y, m, day, k.getUTCHours(), k.getUTCMinutes(), k.getUTCSeconds(), k.getUTCMilliseconds());
  return new Date(out - KST_MS);
}

/** "yyyy-MM-dd" in Korea time. */
export function kstDay(d: Date): string {
  return new Date(d.getTime() + KST_MS).toISOString().slice(0, 10);
}

/**
 * Toss orderId: 6–64 chars of [A-Za-z0-9_=-], unique per charge attempt.
 * Deterministic, so two runs for the same attempt collide on the unique key.
 */
export function orderIdFor(userId: string, dueAt: Date, attempt: number): string {
  const due = dueAt.toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
  return `SP-${userId.replace(/-/g, "").slice(0, 20)}-${due}-${attempt}`;
}

export type BillingState = {
  status: SubscriptionStatus;
  plan_id: string;
  has_card: boolean;
  trial_ends_at: Date | null;
  trial_notice_sent_at: Date | null;
  consented_at: Date | null;
  consent_plan_id: string | null;
  consent_amount: number | null;
  next_billing_at: Date | null;
  cancel_at_period_end: boolean;
  pending_plan_id: string | null;
  past_due_since: Date | null;
  last_payment_attempt_at: Date | null;
};

export type BillingAction =
  | { kind: "none" }
  | { kind: "send_trial_notice" }
  | { kind: "charge"; planId: string; dueAt: Date }
  | { kind: "expire"; reason: "no_consent" | "payment_failed" | "no_card" }
  | { kind: "end_canceled" };

/** Plan that the next charge is for. */
export function planForNextCharge(s: BillingState): string {
  return s.pending_plan_id ?? s.plan_id;
}

/** True when the stored consent covers this plan and amount. */
export function consentCovers(s: BillingState, planId: string, amount: number): boolean {
  return s.consented_at !== null && s.consent_plan_id === planId && s.consent_amount === amount;
}

/**
 * What the daily billing job should do for one subscription now.
 * `priceOf` gives a plan's monthly price.
 */
export function decide(s: BillingState, now: Date, priceOf: (planId: string) => number): BillingAction {
  switch (s.status) {
    case "trialing": {
      if (!s.trial_ends_at) return { kind: "none" };
      if (now >= s.trial_ends_at) {
        if (s.cancel_at_period_end) return { kind: "end_canceled" };
        if (!s.has_card) return { kind: "expire", reason: "no_card" };
        const planId = planForNextCharge(s);
        if (!consentCovers(s, planId, priceOf(planId))) return { kind: "expire", reason: "no_consent" };
        return { kind: "charge", planId, dueAt: s.trial_ends_at };
      }
      if (!s.trial_notice_sent_at && now >= addDays(s.trial_ends_at, -NOTICE_DAYS_BEFORE)) return { kind: "send_trial_notice" };
      return { kind: "none" };
    }
    case "active": {
      if (!s.next_billing_at || now < s.next_billing_at) return { kind: "none" };
      if (s.cancel_at_period_end) return { kind: "end_canceled" };
      if (!s.has_card) return { kind: "expire", reason: "no_card" };
      return { kind: "charge", planId: planForNextCharge(s), dueAt: s.next_billing_at };
    }
    case "past_due": {
      if (s.cancel_at_period_end) return { kind: "end_canceled" };
      const since = s.past_due_since ?? s.next_billing_at;
      if (since && now >= addDays(since, GRACE_DAYS)) return { kind: "expire", reason: "payment_failed" };
      if (!s.has_card) return { kind: "none" }; // waiting for a new card
      if (s.last_payment_attempt_at && now.getTime() - s.last_payment_attempt_at.getTime() < RETRY_INTERVAL_HOURS * 3_600_000) {
        return { kind: "none" };
      }
      if (!s.next_billing_at) return { kind: "none" };
      return { kind: "charge", planId: planForNextCharge(s), dueAt: s.next_billing_at };
    }
    default:
      return { kind: "none" };
  }
}

/** Days left until `end` (rounded up, never negative). */
export function daysLeft(end: Date, now: Date): number {
  return Math.max(0, Math.ceil((end.getTime() - now.getTime()) / DAY_MS));
}
