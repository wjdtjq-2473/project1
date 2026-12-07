import "server-only";
import { createClient } from "@/lib/supabase/server";

export type Profile = { business_name: string | null; contact_name: string | null };
export type PlanInfo = { plan_id: string; status: string; name: string; max_products: number | null; price_krw: number };

/** Profile of the signed-in user (RLS limits the query to their own row). */
export async function getMyProfile(userId: string): Promise<Profile | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("business_name, contact_name")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error("PROFILE_LOAD_FAILED");
  return data;
}

export async function getMyPlan(userId: string): Promise<PlanInfo | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("subscriptions")
    .select("plan_id, status, plans!subscriptions_plan_id_fkey(name, max_products, price_krw)")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error("PLAN_LOAD_FAILED");
  if (!data) return null;
  const plan = (Array.isArray(data.plans) ? data.plans[0] : data.plans) as
    | { name: string; max_products: number | null; price_krw: number }
    | null;
  return {
    plan_id: data.plan_id,
    status: data.status,
    name: plan?.name ?? data.plan_id,
    max_products: plan ? plan.max_products : 0,
    price_krw: plan?.price_krw ?? 0,
  };
}

export type PublicPlan = {
  id: string;
  name: string;
  price_krw: number;
  max_products: number | null;
  features: Record<string, boolean>;
};

export async function listPublicPlans(): Promise<PublicPlan[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("plans")
    .select("id, name, price_krw, max_products, features")
    .eq("is_public", true)
    .order("sort_order");
  if (error) throw new Error("PLANS_LOAD_FAILED");
  return (data ?? []) as PublicPlan[];
}
