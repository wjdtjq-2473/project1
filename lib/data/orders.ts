import "server-only";
import type { OrderLine } from "@/lib/orders/types";
import { createClient } from "@/lib/supabase/server";

/* Read-only queries with the signed-in user's session (RLS applies). */

export const ORDER_PAGE_SIZE = 30;

export type OrderListQuery = {
  days: 7 | 30 | 90;
  status: "all" | "active" | "canceled" | "return";
  link: "all" | "unlinked";
  page: number;
};

const LINE_COLUMNS =
  "id, quantity, canceled_quantity, status, ordered_at, vendor_item_id, product_id, sale_applied, return_restocked, orders(external_order_id, data_source), coupang_items(item_name, option_name), products(id, name, option_name, tracking_started_at)";

const one = <T,>(v: unknown): T | null => (Array.isArray(v) ? (v[0] ?? null) : ((v as T) ?? null));

export async function listOrderLines(userId: string, query: OrderListQuery) {
  const supabase = await createClient();
  const from = (query.page - 1) * ORDER_PAGE_SIZE;
  const since = new Date(Date.now() - query.days * 86_400_000).toISOString();

  let req = supabase
    .from("order_items")
    .select(LINE_COLUMNS, { count: "exact" })
    .eq("user_id", userId)
    .gte("ordered_at", since)
    .order("ordered_at", { ascending: false })
    .order("id", { ascending: true })
    .range(from, from + ORDER_PAGE_SIZE - 1);
  if (query.status === "active") req = req.in("status", ["paid", "preparing", "shipping", "delivered"]);
  if (query.status === "canceled") req = req.eq("status", "canceled");
  if (query.status === "return") req = req.in("status", ["return_requested", "returned"]);
  if (query.link === "unlinked") req = req.is("product_id", null);

  const { data, error, count } = await req;
  if (error) throw new Error("ORDERS_LOAD_FAILED");
  const rows = (data ?? []).map((r) => ({
    ...(r as unknown as OrderLine),
    orders: one<OrderLine["orders"]>(r.orders),
    coupang_items: one<OrderLine["coupang_items"]>(r.coupang_items),
    products: one<OrderLine["products"]>(r.products),
  }));
  return { rows, total: count ?? 0 };
}

/** Units sold per product since `since` (canceled and returned excluded). */
export async function getProductSales(since: Date): Promise<Map<string, number>> {
  const supabase = await createClient();
  // One row per product; the API caps a response at 1,000 rows, so page it.
  const PAGE = 1000;
  const out = new Map<string, number>();
  for (let from = 0; from < 100_000; from += PAGE) {
    const { data, error } = await supabase
      .rpc("product_sales_since", { p_since: since.toISOString() })
      .order("product_id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error("SALES_LOAD_FAILED");
    const rows = (data ?? []) as { product_id: string; units: number }[];
    for (const r of rows) out.set(r.product_id, Number(r.units));
    if (rows.length < PAGE) break;
  }
  return out;
}

/** Units sold per Korea-time day for the last `days` days, zero-filled. */
export async function getDailySales(days: number): Promise<{ day: string; units: number }[]> {
  const supabase = await createClient();
  const since = new Date(Date.now() - (days - 1) * 86_400_000);
  const kstDay = (d: Date) => new Date(d.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
  const startDay = kstDay(since);
  const { data, error } = await supabase.rpc("daily_sales_since", {
    p_since: new Date(`${startDay}T00:00:00+09:00`).toISOString(),
  });
  if (error) throw new Error("SALES_LOAD_FAILED");
  const byDay = new Map(((data ?? []) as { day: string; units: number }[]).map((r) => [r.day, Number(r.units)]));
  const out: { day: string; units: number }[] = [];
  for (let i = 0; i < days; i++) {
    const day = kstDay(new Date(since.getTime() + i * 86_400_000));
    out.push({ day, units: byDay.get(day) ?? 0 });
  }
  return out;
}

/**
 * Start of the sales history we hold: the earliest range covered by a
 * successful order sync. Null when orders were never synced.
 */
export async function getSalesHistoryStart(userId: string): Promise<Date | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("sync_logs")
    .select("range_from")
    .eq("user_id", userId)
    .eq("job_type", "orders")
    .eq("status", "success")
    .not("range_from", "is", null)
    .order("range_from", { ascending: true })
    .limit(1);
  if (error) throw new Error("SYNC_LOGS_LOAD_FAILED");
  return data?.[0]?.range_from ? new Date(data[0].range_from as string) : null;
}
