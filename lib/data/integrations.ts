import "server-only";
import { INTEGRATION_COLUMNS, type CoupangItem, type Integration, type SyncLog } from "@/lib/integrations/types";
import { createClient } from "@/lib/supabase/server";

/*
 * Read-only queries with the signed-in user's session (RLS applies).
 * The browser role cannot select the encrypted key columns at all.
 */

export const COUPANG_ITEM_PAGE_SIZE = 20;

const ITEM_COLUMNS =
  "id, data_source, seller_product_id, vendor_item_id, item_name, option_name, last_seen_at, product_id, products(id, name, sku, option_name)";

function normalizeItem(row: Record<string, unknown>): CoupangItem {
  const p = row.products;
  return { ...(row as CoupangItem), products: (Array.isArray(p) ? (p[0] ?? null) : (p ?? null)) as CoupangItem["products"] };
}

export async function getMyIntegration(userId: string): Promise<Integration | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("integrations")
    .select(INTEGRATION_COLUMNS)
    .eq("user_id", userId)
    .eq("provider", "coupang")
    .maybeSingle();
  if (error) throw new Error("INTEGRATION_LOAD_FAILED");
  return data as Integration | null;
}

export type CoupangItemQuery = { page: number; link: "all" | "unlinked" | "linked" };

export async function listCoupangItems(userId: string, dataSource: "mock" | "live", query: CoupangItemQuery) {
  const supabase = await createClient();
  const from = (query.page - 1) * COUPANG_ITEM_PAGE_SIZE;
  let req = supabase
    .from("coupang_items")
    .select(ITEM_COLUMNS, { count: "exact" })
    .eq("user_id", userId)
    .eq("data_source", dataSource)
    .order("item_name", { ascending: true })
    .order("vendor_item_id", { ascending: true })
    .range(from, from + COUPANG_ITEM_PAGE_SIZE - 1);
  if (query.link === "unlinked") req = req.is("product_id", null);
  if (query.link === "linked") req = req.not("product_id", "is", null);

  const { data, error, count } = await req;
  if (error) throw new Error("COUPANG_ITEMS_LOAD_FAILED");
  return { items: (data ?? []).map(normalizeItem), total: count ?? 0 };
}

export async function countCoupangItems(userId: string, dataSource: "mock" | "live") {
  const supabase = await createClient();
  const [all, unlinked] = await Promise.all([
    supabase.from("coupang_items").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("data_source", dataSource),
    supabase
      .from("coupang_items")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("data_source", dataSource)
      .is("product_id", null),
  ]);
  if (all.error || unlinked.error) throw new Error("COUPANG_ITEMS_COUNT_FAILED");
  return { total: all.count ?? 0, unlinked: unlinked.count ?? 0 };
}

export async function getCoupangItem(userId: string, itemId: string): Promise<CoupangItem | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("coupang_items").select(ITEM_COLUMNS).eq("user_id", userId).eq("id", itemId).maybeSingle();
  if (error) throw new Error("COUPANG_ITEM_LOAD_FAILED");
  return data ? normalizeItem(data) : null;
}

export async function listRecentSyncLogs(userId: string, limit = 5): Promise<SyncLog[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("sync_logs")
    .select("id, job_type, trigger_source, attempt, status, items_processed, error_message, started_at, finished_at")
    .eq("user_id", userId)
    .order("started_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error("SYNC_LOGS_LOAD_FAILED");
  return (data ?? []) as SyncLog[];
}

/** Unlinked options for the bulk-create screen (oldest names first, capped). */
export async function listUnlinkedCoupangItems(userId: string, dataSource: "mock" | "live", limit: number) {
  const supabase = await createClient();
  const { data, error, count } = await supabase
    .from("coupang_items")
    .select("id, vendor_item_id, item_name, option_name", { count: "exact" })
    .eq("user_id", userId)
    .eq("data_source", dataSource)
    .is("product_id", null)
    .order("item_name", { ascending: true })
    .order("vendor_item_id", { ascending: true })
    .limit(limit);
  if (error) throw new Error("COUPANG_ITEMS_LOAD_FAILED");
  return {
    items: (data ?? []).map((r) => ({ id: r.id as string, vendor_item_id: String(r.vendor_item_id), item_name: r.item_name as string, option_name: (r.option_name as string | null) ?? null })),
    total: count ?? 0,
  };
}
