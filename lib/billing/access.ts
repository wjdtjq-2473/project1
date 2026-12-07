import "server-only";
import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { type Access, accessOf, type SubscriptionStatus } from "./policy";

/*
 * Who may do what, from the subscription status:
 *   needs_card → only the card page
 *   full       → everything
 *   read_only  → can look at everything, cannot change data
 * Server actions call assertCanWrite(); the UI only hides buttons.
 */

export type MyBilling = {
  plan_id: string;
  status: SubscriptionStatus;
  access: Access;
  trial_ends_at: string | null;
  trial_notice_sent_at: string | null;
  cancel_at_period_end: boolean;
  payment_mode: "mock" | "toss_test" | null;
  card_number_masked: string | null;
  card_registered_at: string | null;
  consented_at: string | null;
  consent_plan_id: string | null;
  consent_amount: number | null;
  next_billing_at: string | null;
  current_period_end: string | null;
  pending_plan_id: string | null;
  past_due_since: string | null;
};

// Only non-secret columns (the billing key and customer key are not granted to users).
const COLUMNS =
  "plan_id, status, trial_ends_at, trial_notice_sent_at, cancel_at_period_end, payment_mode, card_number_masked, card_registered_at, consented_at, consent_plan_id, consent_amount, next_billing_at, current_period_end, pending_plan_id, past_due_since";

/** The signed-in user's own subscription (RLS: own row only). Cached per request. */
export const getMyBilling = cache(async (userId: string): Promise<MyBilling | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("subscriptions").select(COLUMNS).eq("user_id", userId).maybeSingle();
  if (error) throw new Error("BILLING_LOAD_FAILED");
  if (!data) return null;
  return { ...(data as Omit<MyBilling, "access">), access: accessOf(data.status as string) };
});

export const READ_ONLY_MESSAGE = "지금은 보기만 가능한 상태입니다. '구독 및 결제'에서 구독을 다시 시작하면 바로 쓸 수 있습니다.";
export const NEEDS_CARD_MESSAGE = "카드를 먼저 등록해 주세요. 등록 후 30일 무료 체험이 시작됩니다.";

/** Null when the user may change data, otherwise the message to show. */
export async function writeBlockedMessage(userId: string): Promise<string | null> {
  const b = await getMyBilling(userId);
  const access = b?.access ?? "needs_card";
  if (access === "full") return null;
  return access === "read_only" ? READ_ONLY_MESSAGE : NEEDS_CARD_MESSAGE;
}

/** For background work (auto sync, alerts): which of these users have full access. */
export async function usersWithFullAccess(userIds: string[]): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const admin = createAdminClient();
  const { data, error } = await admin.from("subscriptions").select("user_id, status").in("user_id", userIds);
  if (error) throw new Error("ACCESS_LOAD_FAILED");
  return new Set((data ?? []).filter((r) => accessOf(r.status as string) === "full").map((r) => r.user_id as string));
}
