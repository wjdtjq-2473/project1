import "server-only";
import { createClient } from "@/lib/supabase/server";

export type PaymentRow = {
  id: string;
  order_id: string;
  plan_id: string;
  amount: number;
  mode: "mock" | "toss_test";
  status: "pending" | "paid" | "failed";
  attempt: number;
  period_start: string | null;
  period_end: string | null;
  error_code: string | null;
  created_at: string;
  paid_at: string | null;
};

/** The signed-in user's own payment attempts, newest first (RLS: own rows only). */
export async function listMyPayments(userId: string, limit = 24): Promise<PaymentRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("payments")
    .select("id, order_id, plan_id, amount, mode, status, attempt, period_start, period_end, error_code, created_at, paid_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error("PAYMENTS_LOAD_FAILED");
  return (data ?? []) as PaymentRow[];
}
