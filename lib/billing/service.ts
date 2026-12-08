import "server-only";
import { getSiteUrl } from "@/lib/env";
import { decryptSecret, encryptSecret } from "@/lib/crypto/credentials";
import { getCredentialsEncryptionKey, getPaymentMode, getTossTestKeys, isIntegrationConfigured, type PaymentMode } from "@/lib/env.server";
import { deliver, getMailer } from "@/lib/notifications/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildExpiredEmail, buildPaymentFailedEmail, buildPaymentSucceededEmail, buildTrialNoticeEmail } from "./emails";
import {
  addDays,
  addMonthsKst,
  type BillingState,
  decide,
  GRACE_DAYS,
  NOTICE_DAYS_BEFORE,
  orderIdFor,
  planForNextCharge,
  RETRY_INTERVAL_HOURS,
  type SubscriptionStatus,
  TRIAL_DAYS,
} from "./policy";
import { createMockProvider, newCustomerKey, type PaymentProvider } from "./provider";
import { createTossProvider } from "./toss";

/*
 * Subscription billing (server only). Every query is filtered by the user id
 * the caller got from requireUser() (or, in the daily job, from the row
 * itself). The billing key is decrypted only right before a charge and is
 * never logged or returned.
 */

type Admin = ReturnType<typeof createAdminClient>;
type Plan = { id: string; name: string; price_krw: number; max_products: number | null };

const SUB_COLUMNS =
  "user_id, plan_id, status, customer_key, billing_key_encrypted, payment_mode, card_number_masked, trial_ends_at, trial_notice_sent_at, consented_at, consent_plan_id, consent_amount, next_billing_at, cancel_at_period_end, pending_plan_id, past_due_since, last_payment_attempt_at, current_period_end";

type SubRow = {
  user_id: string;
  plan_id: string;
  status: SubscriptionStatus;
  customer_key: string | null;
  billing_key_encrypted: string | null;
  payment_mode: PaymentMode | null;
  card_number_masked: string | null;
  trial_ends_at: string | null;
  trial_notice_sent_at: string | null;
  consented_at: string | null;
  consent_plan_id: string | null;
  consent_amount: number | null;
  next_billing_at: string | null;
  cancel_at_period_end: boolean;
  pending_plan_id: string | null;
  past_due_since: string | null;
  last_payment_attempt_at: string | null;
  current_period_end: string | null;
};

export class BillingError extends Error {
  constructor(public readonly userMessage: string) {
    super("BILLING_ERROR");
    this.name = "BillingError";
  }
}

const billingKeyContext = (userId: string) => `stockpilot:billing:${userId}:billing_key`;
const d = (s: string | null) => (s ? new Date(s) : null);

export function providerFor(mode: PaymentMode): PaymentProvider {
  return mode === "toss_test" ? createTossProvider(getTossTestKeys().secretKey) : createMockProvider();
}

function stateOf(s: SubRow): BillingState {
  return {
    status: s.status,
    plan_id: s.plan_id,
    has_card: Boolean(s.billing_key_encrypted),
    trial_ends_at: d(s.trial_ends_at),
    trial_notice_sent_at: d(s.trial_notice_sent_at),
    consented_at: d(s.consented_at),
    consent_plan_id: s.consent_plan_id,
    consent_amount: s.consent_amount,
    next_billing_at: d(s.next_billing_at),
    cancel_at_period_end: s.cancel_at_period_end,
    pending_plan_id: s.pending_plan_id,
    past_due_since: d(s.past_due_since),
    last_payment_attempt_at: d(s.last_payment_attempt_at),
  };
}

async function loadPlans(admin: Admin): Promise<Map<string, Plan>> {
  const { data, error } = await admin.from("plans").select("id, name, price_krw, max_products");
  if (error) throw new Error("PLANS_LOAD_FAILED");
  return new Map((data ?? []).map((p) => [p.id as string, p as Plan]));
}

async function loadSub(admin: Admin, userId: string): Promise<SubRow> {
  const { data, error } = await admin.from("subscriptions").select(SUB_COLUMNS).eq("user_id", userId).maybeSingle();
  if (error || !data) throw new Error("SUBSCRIPTION_LOAD_FAILED");
  return data as SubRow;
}

async function updateSub(admin: Admin, userId: string, patch: Record<string, unknown>) {
  const { error } = await admin.from("subscriptions").update(patch).eq("user_id", userId);
  if (error) throw new Error("SUBSCRIPTION_UPDATE_FAILED");
}

async function accountEmail(admin: Admin, userId: string): Promise<string | null> {
  const { data } = await admin.auth.admin.getUserById(userId);
  return data.user?.email ?? null;
}

/** Billing notices go to the account e-mail. Never throws. */
async function notify(admin: Admin, userId: string, mail: { subject: string; text: string; html: string }) {
  try {
    const to = await accountEmail(admin, userId);
    if (to) await deliver(admin, userId, "billing", to, mail, getMailer());
  } catch (err) {
    console.error("[billing] notice failed", err instanceof Error ? err.message.slice(0, 60) : "unknown");
  }
}

async function countProducts(admin: Admin, userId: string): Promise<number> {
  const { count, error } = await admin.from("products").select("id", { count: "exact", head: true }).eq("user_id", userId);
  if (error) throw new Error("PRODUCT_COUNT_FAILED");
  return count ?? 0;
}

// ---------------------------------------------------------------------
// Card registration
// ---------------------------------------------------------------------

/** Make sure the user has a random customerKey; return what the card page needs. */
export async function startCardRegistration(userId: string): Promise<{ mode: PaymentMode; customerKey: string; clientKey: string | null }> {
  const mode = getPaymentMode();
  const clientKey = mode === "toss_test" ? getTossTestKeys().clientKey : null;
  const admin = createAdminClient();
  const sub = await loadSub(admin, userId);
  if (sub.customer_key) return { mode, customerKey: sub.customer_key, clientKey };
  const customerKey = newCustomerKey();
  const { data, error } = await admin
    .from("subscriptions")
    .update({ customer_key: customerKey })
    .eq("user_id", userId)
    .is("customer_key", null)
    .select("customer_key");
  if (error) throw new Error("CUSTOMER_KEY_SAVE_FAILED");
  if (data && data.length > 0) return { mode, customerKey, clientKey };
  // Another request set it first.
  return { mode, customerKey: (await loadSub(admin, userId)).customer_key!, clientKey };
}

/**
 * Exchange the authKey from the card window for a billing key and store it
 * encrypted. No money is taken here. Since 8-3 the trial starts at sign-up,
 * so this only stores the card; `firstTrial` covers accounts still left in
 * the old "incomplete" state.
 */
export async function completeCardRegistration(userId: string, authKey: string, customerKey: string): Promise<{ firstTrial: boolean }> {
  const admin = createAdminClient();
  const sub = await loadSub(admin, userId);
  // The customerKey in the return URL must be this user's own key.
  if (!sub.customer_key || sub.customer_key !== customerKey) throw new BillingError("카드 등록 정보가 이 계정과 맞지 않습니다. 다시 시도해 주세요.");
  if (authKey.length < 1 || authKey.length > 300) throw new BillingError("카드 등록 정보가 올바르지 않습니다.");

  const mode = getPaymentMode();
  const provider = providerFor(mode);
  const issued = await provider.issueBillingKey(authKey, customerKey);
  if (!issued.ok) throw new BillingError(`카드를 등록하지 못했습니다. (${issued.message})`);

  const { key, version } = getCredentialsEncryptionKey();
  const now = new Date();
  const firstTrial = sub.status === "incomplete";
  const patch: Record<string, unknown> = {
    billing_key_encrypted: encryptSecret(issued.billingKey, key, version, billingKeyContext(userId)),
    payment_mode: mode,
    card_number_masked: issued.cardNumberMasked,
    card_issuer_code: issued.cardIssuerCode,
    card_registered_at: now.toISOString(),
    billing_provider: "tosspayments",
  };
  if (firstTrial) {
    Object.assign(patch, {
      status: "trialing",
      trial_ends_at: addDays(now, TRIAL_DAYS).toISOString(),
      current_period_start: now.toISOString(),
      current_period_end: addDays(now, TRIAL_DAYS).toISOString(),
    });
  }
  if (sub.status === "past_due") patch.last_payment_attempt_at = null; // retry with the new card on the next run
  await updateSub(admin, userId, patch);

  // Remove the old card at the provider (best effort; it is no longer stored here).
  if (sub.billing_key_encrypted && sub.payment_mode) {
    try {
      const old = decryptSecret(sub.billing_key_encrypted, key, billingKeyContext(userId));
      await providerFor(sub.payment_mode).deleteBillingKey(old);
    } catch {
      console.error("[billing] old billing key removal failed");
    }
  }
  if (sub.status === "past_due") await runBillingForUser(userId);
  return { firstTrial };
}

// ---------------------------------------------------------------------
// Consent, cancel, plan change
// ---------------------------------------------------------------------

/**
 * Record consent to the paid conversion (plan + price as shown now).
 * Expired / canceled users with a card are charged right away and reactivated.
 */
/** Fixed key for the confirmation shown on /billing after the page reloads. */
export type BillingNotice =
  | "consented"
  | "reactivated"
  | "cancel_scheduled"
  | "canceled"
  | "resumed"
  | "plan_changed"
  | "plan_changed_reconsent"
  | "plan_scheduled"
  | "plan_unscheduled";
export type BillingOutcome = { notice: BillingNotice | null; message: string };

export async function giveConsent(userId: string): Promise<BillingOutcome> {
  const admin = createAdminClient();
  const [sub, plans] = await Promise.all([loadSub(admin, userId), loadPlans(admin)]);
  const planId = planForNextCharge(stateOf(sub));
  const plan = plans.get(planId);
  if (!plan) throw new BillingError("요금제 정보를 찾을 수 없습니다.");
  const now = new Date();
  const consent = { consented_at: now.toISOString(), consent_plan_id: plan.id, consent_amount: plan.price_krw, cancel_at_period_end: false };

  if (sub.status === "trialing") {
    if (!sub.billing_key_encrypted) throw new BillingError("먼저 카드를 등록해 주세요.");
    await updateSub(admin, userId, consent);
    return { notice: "consented", message: `유료 전환에 동의했습니다. 체험이 끝나는 날 ${plan.name} 월 ${plan.price_krw.toLocaleString("ko-KR")}원이 결제됩니다.` };
  }
  if (sub.status === "expired" || sub.status === "canceled") {
    if (!sub.billing_key_encrypted) throw new BillingError("먼저 카드를 등록해 주세요.");
    if (plan.max_products !== null && (await countProducts(admin, userId)) > plan.max_products) {
      throw new BillingError(`등록된 상품이 ${plan.max_products}개를 넘어 ${plan.name} 요금제로 다시 시작할 수 없습니다. Pro 요금제를 선택해 주세요.`);
    }
    await updateSub(admin, userId, consent);
    const fresh = await loadSub(admin, userId);
    const r = await chargeOnce(admin, fresh, plan, now, { reactivate: true });
    if (r === "paid") return { notice: "reactivated", message: "결제가 완료되어 다시 모든 기능을 쓸 수 있습니다." };
    if (r === "unknown") return { notice: null, message: "결제 결과를 확인하는 중입니다. 잠시 후 새로고침해 주세요." };
    if (r === "busy") return { notice: null, message: "이미 결제를 처리하고 있습니다. 잠시 후 새로고침해 주세요." };
    throw new BillingError("결제에 실패했습니다. 카드를 확인하거나 다른 카드로 바꿔 주세요.");
  }
  throw new BillingError("지금은 동의할 내용이 없습니다.");
}

/**
 * Cancel: nothing more is charged. Access lasts until the end of the trial or
 * paid period; then the billing key is deleted and the status becomes canceled.
 */
export async function cancelSubscription(userId: string): Promise<BillingOutcome> {
  const admin = createAdminClient();
  const sub = await loadSub(admin, userId);
  if (sub.status === "incomplete") throw new BillingError("아직 시작된 구독이 없습니다.");
  if (sub.status === "expired" || sub.status === "canceled") throw new BillingError("이미 이용이 중지된 상태입니다.");
  await updateSub(admin, userId, { cancel_at_period_end: true, consented_at: null, consent_plan_id: null, consent_amount: null, pending_plan_id: null });
  if (sub.status === "past_due") {
    await endCanceled(admin, sub);
    return { notice: "canceled", message: "구독을 해지했습니다. 지금부터는 보기만 가능합니다." };
  }
  return { notice: "cancel_scheduled", message: "해지가 예약되었습니다." };
}

/** Undo a scheduled cancellation (before the period ends). */
export async function resumeSubscription(userId: string): Promise<BillingOutcome> {
  const admin = createAdminClient();
  const sub = await loadSub(admin, userId);
  if (!sub.cancel_at_period_end || (sub.status !== "trialing" && sub.status !== "active")) throw new BillingError("해지 예약된 구독이 없습니다.");
  await updateSub(admin, userId, { cancel_at_period_end: false });
  return { notice: "resumed", message: "해지 예약을 취소했습니다." };
}

/**
 * Change plan. During the trial it applies now (and the earlier consent is
 * cleared, because the price changed). Otherwise from the next billing date.
 */
export async function changePlan(userId: string, planId: string): Promise<BillingOutcome> {
  const admin = createAdminClient();
  const [sub, plans] = await Promise.all([loadSub(admin, userId), loadPlans(admin)]);
  const plan = plans.get(planId);
  if (!plan || plan.price_krw <= 0) throw new BillingError("선택할 수 없는 요금제입니다.");
  if (plan.max_products !== null && (await countProducts(admin, userId)) > plan.max_products) {
    throw new BillingError(`등록된 상품이 ${plan.max_products}개를 넘어 ${plan.name} 요금제로 바꿀 수 없습니다. 상품을 정리한 뒤 다시 시도해 주세요.`);
  }
  switch (sub.status) {
    case "incomplete":
    case "trialing": {
      if (sub.plan_id === planId && !sub.pending_plan_id) return { notice: null, message: `이미 ${plan.name} 요금제입니다.` };
      const consentKept = sub.consent_plan_id === planId && sub.consent_amount === plan.price_krw;
      await updateSub(admin, userId, {
        plan_id: planId,
        pending_plan_id: null,
        ...(consentKept ? {} : { consented_at: null, consent_plan_id: null, consent_amount: null }),
      });
      return sub.status === "trialing" && sub.consented_at && !consentKept
        ? { notice: "plan_changed_reconsent", message: "요금제를 바꿨습니다." }
        : { notice: "plan_changed", message: "요금제를 바꿨습니다." };
    }
    case "active":
    case "past_due": {
      const pending = sub.plan_id === planId ? null : planId;
      await updateSub(admin, userId, { pending_plan_id: pending, consent_plan_id: planId, consent_amount: plan.price_krw, consented_at: new Date().toISOString() });
      return pending ? { notice: "plan_scheduled", message: "요금제 변경을 예약했습니다." } : { notice: "plan_unscheduled", message: "요금제 변경 예약을 취소했습니다." };
    }
    default: {
      await updateSub(admin, userId, { plan_id: planId, pending_plan_id: null, consented_at: null, consent_plan_id: null, consent_amount: null });
      return { notice: "plan_changed", message: `${plan.name} 요금제를 선택했습니다.` };
    }
  }
}

// ---------------------------------------------------------------------
// Charging
// ---------------------------------------------------------------------

type ChargeOutcome = "paid" | "failed" | "unknown" | "busy";

async function applyPaid(admin: Admin, userId: string, planId: string, periodStart: Date, paymentId: string, paymentKey: string) {
  const periodEnd = addMonthsKst(periodStart, 1);
  await admin
    .from("payments")
    .update({ status: "paid", payment_key: paymentKey, paid_at: new Date().toISOString(), period_start: periodStart.toISOString(), period_end: periodEnd.toISOString() })
    .eq("id", paymentId)
    .eq("user_id", userId);
  await updateSub(admin, userId, {
    status: "active",
    plan_id: planId,
    pending_plan_id: null,
    current_period_start: periodStart.toISOString(),
    current_period_end: periodEnd.toISOString(),
    next_billing_at: periodEnd.toISOString(),
    past_due_since: null,
    cancel_at_period_end: false,
  });
  return periodEnd;
}

/**
 * One charge attempt. A payments row (unique orderId, unique user+due+attempt)
 * is written BEFORE calling the provider, so a second run cannot charge the
 * same attempt again. While any attempt is still unresolved nothing new is tried.
 */
async function chargeOnce(admin: Admin, sub: SubRow, plan: Plan, dueAt: Date, opts: { reactivate?: boolean } = {}): Promise<ChargeOutcome> {
  const userId = sub.user_id;
  if (!sub.billing_key_encrypted || !sub.customer_key || !sub.payment_mode) return "failed";

  const { count: pendingCount } = await admin.from("payments").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("status", "pending");
  if ((pendingCount ?? 0) > 0) return "busy";

  // Earlier attempts for this due date. If one is already paid (another run
  // finished first, from a fresher state) there is nothing to do.
  const { data: tries, error: triesError } = await admin
    .from("payments")
    .select("status")
    .eq("user_id", userId)
    .eq("due_at", dueAt.toISOString());
  if (triesError) throw new Error("PAYMENTS_LOAD_FAILED");
  if ((tries ?? []).some((t) => t.status !== "failed")) return "busy";
  const attempt = (tries ?? []).length + 1;
  const orderId = orderIdFor(userId, dueAt, attempt);
  const now = new Date();

  const { data: payment, error: insertError } = await admin
    .from("payments")
    .insert({ user_id: userId, order_id: orderId, plan_id: plan.id, amount: plan.price_krw, mode: sub.payment_mode, due_at: dueAt.toISOString(), attempt })
    .select("id")
    .single();
  // Unique order_id / (user, due, attempt) / one live payment per due date:
  // another run already took this one.
  if (insertError || !payment) return "busy";
  await updateSub(admin, userId, { last_payment_attempt_at: now.toISOString() });

  const { key } = getCredentialsEncryptionKey();
  const billingKey = decryptSecret(sub.billing_key_encrypted, key, billingKeyContext(userId));
  const result = await providerFor(sub.payment_mode).charge({
    billingKey,
    customerKey: sub.customer_key,
    amount: plan.price_krw,
    orderId,
    orderName: `StockPilot ${plan.name} 월 구독`,
  });
  const testMode = true; // every mode built so far is a test mode

  if (result.outcome === "paid") {
    const periodEnd = await applyPaid(admin, userId, plan.id, dueAt, payment.id, result.paymentKey);
    await notify(admin, userId, buildPaymentSucceededEmail({ planName: plan.name, amount: plan.price_krw, periodEnd, orderId, testMode }, getSiteUrl()));
    return "paid";
  }
  if (result.outcome === "unknown") return "unknown"; // stays pending; reconcilePending() settles it

  await admin.from("payments").update({ status: "failed", error_code: result.code }).eq("id", payment.id).eq("user_id", userId);
  if (opts.reactivate) return "failed"; // stays expired/canceled; the user sees the error now
  if (sub.status !== "past_due") {
    await updateSub(admin, userId, { status: "past_due", past_due_since: now.toISOString(), next_billing_at: dueAt.toISOString() });
    await notify(
      admin,
      userId,
      buildPaymentFailedEmail({ planName: plan.name, amount: plan.price_krw, reason: result.message, graceEndsAt: addDays(now, GRACE_DAYS), testMode }, getSiteUrl()),
    );
  }
  return "failed";
}

/** Settle attempts whose result was unclear (timeout etc.) by asking the provider. */
async function reconcilePending(admin: Admin, userId: string, now: Date) {
  const { data } = await admin
    .from("payments")
    .select("id, order_id, plan_id, amount, mode, due_at")
    .eq("user_id", userId)
    .eq("status", "pending")
    .lt("created_at", new Date(now.getTime() - 10 * 60_000).toISOString());
  for (const p of data ?? []) {
    const r = await providerFor(p.mode as PaymentMode).lookupOrder(p.order_id as string);
    if ("error" in r) continue;
    if (r.found && r.paid && r.paymentKey && (r.amount === null || r.amount === p.amount)) {
      await applyPaid(admin, userId, p.plan_id as string, new Date(p.due_at as string), p.id as string, r.paymentKey);
    } else {
      await admin.from("payments").update({ status: "failed", error_code: r.found ? "NOT_PAID" : "NOT_FOUND_AFTER_TIMEOUT" }).eq("id", p.id).eq("user_id", userId);
    }
  }
}

async function endCanceled(admin: Admin, sub: SubRow) {
  if (sub.billing_key_encrypted && sub.payment_mode) {
    try {
      const { key } = getCredentialsEncryptionKey();
      await providerFor(sub.payment_mode).deleteBillingKey(decryptSecret(sub.billing_key_encrypted, key, billingKeyContext(sub.user_id)));
    } catch {
      console.error("[billing] billing key removal failed");
    }
  }
  await updateSub(admin, sub.user_id, {
    status: "canceled",
    cancel_at_period_end: false,
    billing_key_encrypted: null,
    card_number_masked: null,
    card_issuer_code: null,
    next_billing_at: null,
    past_due_since: null,
    consented_at: null,
    consent_plan_id: null,
    consent_amount: null,
  });
  await notify(admin, sub.user_id, buildExpiredEmail({ reason: "canceled", testMode: true }, getSiteUrl()));
}

export type BillingRunResult = { action: string; outcome?: string };

/** Run the billing rules for one user now. */
export async function runBillingForUser(userId: string, now: Date = new Date()): Promise<BillingRunResult> {
  const admin = createAdminClient();
  await reconcilePending(admin, userId, now);
  const [sub, plans] = await Promise.all([loadSub(admin, userId), loadPlans(admin)]);
  const priceOf = (id: string) => plans.get(id)?.price_krw ?? -1;
  const action = decide(stateOf(sub), now, priceOf);

  switch (action.kind) {
    case "none":
      return { action: "none" };
    case "send_trial_notice": {
      // Claim the notice first so two runs never send it twice.
      const { data } = await admin
        .from("subscriptions")
        .update({ trial_notice_sent_at: now.toISOString() })
        .eq("user_id", userId)
        .is("trial_notice_sent_at", null)
        .select("user_id");
      if (!data || data.length === 0) return { action: "send_trial_notice", outcome: "already_sent" };
      const plan = plans.get(planForNextCharge(stateOf(sub)));
      if (plan && sub.trial_ends_at) {
        await notify(
          admin,
          userId,
          buildTrialNoticeEmail(
            { trialEndsAt: new Date(sub.trial_ends_at), planName: plan.name, amount: plan.price_krw, hasCard: Boolean(sub.billing_key_encrypted), cardLabel: sub.card_number_masked, testMode: true },
            getSiteUrl(),
          ),
        );
      }
      return { action: "send_trial_notice", outcome: "sent" };
    }
    case "charge": {
      const plan = plans.get(action.planId);
      if (!plan) return { action: "charge", outcome: "no_plan" };
      return { action: "charge", outcome: await chargeOnce(admin, sub, plan, action.dueAt) };
    }
    case "expire": {
      await updateSub(admin, userId, { status: "expired", next_billing_at: null, past_due_since: null, consented_at: null, consent_plan_id: null, consent_amount: null });
      await notify(admin, userId, buildExpiredEmail({ reason: action.reason, testMode: true }, getSiteUrl()));
      return { action: "expire", outcome: action.reason };
    }
    case "end_canceled":
      await endCanceled(admin, sub);
      return { action: "end_canceled" };
  }
}

/** Daily job: every subscription that may need something. Counts only, no user data. */
export async function runBillingJob(now: Date = new Date()): Promise<Record<string, number>> {
  const admin = createAdminClient();
  const { data, error } = await admin.from("subscriptions").select("user_id").in("status", ["trialing", "active", "past_due"]);
  if (error) throw new Error("BILLING_JOB_LOAD_FAILED");
  const summary: Record<string, number> = { checked: 0, failed: 0 };
  for (const row of data ?? []) {
    summary.checked++;
    try {
      const r = await runBillingForUser(row.user_id as string, now);
      const k = r.outcome ? `${r.action}:${r.outcome}` : r.action;
      summary[k] = (summary[k] ?? 0) + 1;
    } catch (err) {
      summary.failed++;
      console.error("[billing] job item failed", err instanceof Error ? err.message.slice(0, 60) : "unknown");
    }
  }
  return summary;
}

// ---------------------------------------------------------------------
// Test tools (test payment modes only): move this user's billing dates
// so the trial end / next charge can be tried without waiting days.
// ---------------------------------------------------------------------

export function billingTestToolsEnabled(): boolean {
  // Only test modes exist today. A live mode must turn this off.
  return getPaymentMode() === "mock" || getPaymentMode() === "toss_test";
}

const SHIFT_COLUMNS = [
  "trial_ends_at",
  "trial_notice_sent_at",
  "next_billing_at",
  "past_due_since",
  "last_payment_attempt_at",
  "current_period_start",
  "current_period_end",
] as const;

/** Move every billing date of this user `hours` into the past. */
export async function shiftBillingClock(userId: string, hours: number) {
  if (!billingTestToolsEnabled()) throw new BillingError("테스트 모드에서만 쓸 수 있습니다.");
  const admin = createAdminClient();
  const { data, error } = await admin.from("subscriptions").select(SHIFT_COLUMNS.join(", ")).eq("user_id", userId).single();
  if (error || !data) throw new Error("SUBSCRIPTION_LOAD_FAILED");
  const row = data as unknown as Record<string, string | null>;
  const patch: Record<string, string> = {};
  const back = (v: string) => new Date(new Date(v).getTime() - hours * 3_600_000).toISOString();
  for (const c of SHIFT_COLUMNS) if (row[c]) patch[c] = back(row[c]!);
  if (Object.keys(patch).length > 0) await updateSub(admin, userId, patch);

  // Payment rows move too, so retries keep counting on the same due date.
  // Oldest first: every row moves by the same amount, so no two rows ever
  // share (due_at, attempt) on the way.
  const { data: rows, error: payError } = await admin
    .from("payments")
    .select("id, due_at, period_start, period_end, created_at, paid_at")
    .eq("user_id", userId)
    .order("due_at", { ascending: true });
  if (payError) throw new Error("PAYMENTS_LOAD_FAILED");
  for (const r of rows ?? []) {
    const moved: Record<string, string> = { due_at: back(r.due_at as string), created_at: back(r.created_at as string) };
    for (const c of ["period_start", "period_end", "paid_at"] as const) if (r[c]) moved[c] = back(r[c] as string);
    const { error } = await admin.from("payments").update(moved).eq("id", r.id).eq("user_id", userId);
    if (error) throw new Error("PAYMENTS_SHIFT_FAILED");
  }
}

/** Hours until the next thing the billing job would do (for the test tool). */
export async function hoursToNextBillingEvent(userId: string, now = new Date()): Promise<number | null> {
  const admin = createAdminClient();
  const s = stateOf(await loadSub(admin, userId));
  let at: Date | null = null;
  if (s.status === "trialing" && s.trial_ends_at) {
    at = !s.trial_notice_sent_at && addDays(s.trial_ends_at, -NOTICE_DAYS_BEFORE) > now ? addDays(s.trial_ends_at, -NOTICE_DAYS_BEFORE) : s.trial_ends_at;
  } else if (s.status === "active") at = s.next_billing_at;
  else if (s.status === "past_due" && s.last_payment_attempt_at) at = new Date(s.last_payment_attempt_at.getTime() + RETRY_INTERVAL_HOURS * 3_600_000);
  if (!at) return null;
  return Math.max(0, (at.getTime() - now.getTime()) / 3_600_000);
}

export const billingReady = () => isIntegrationConfigured();
