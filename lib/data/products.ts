import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { ProductListQuery } from "@/lib/products/validation";
import { PRODUCT_COLUMNS, type Product, type StockMovement } from "@/lib/products/types";

/*
 * All queries run with the signed-in user's session, so RLS restricts them
 * to that user's rows. The explicit user_id filter is a second guard and
 * lets Postgres use the (user_id, ...) indexes.
 */

export const PRODUCT_PAGE_SIZE = 20;

function normalize(row: Record<string, unknown>): Product {
  return { ...(row as Product), unit_cost: row.unit_cost === null ? null : Number(row.unit_cost), sale_price: row.sale_price == null ? null : Number(row.sale_price) };
}

export async function listProducts(userId: string, query: ProductListQuery) {
  const supabase = await createClient();
  const from = (query.page - 1) * PRODUCT_PAGE_SIZE;

  let req = supabase
    .from("products")
    .select(PRODUCT_COLUMNS, { count: "exact" })
    .eq("user_id", userId)
    .order("name", { ascending: true })
    .order("sku", { ascending: true })
    .range(from, from + PRODUCT_PAGE_SIZE - 1);

  if (query.status !== "all") req = req.eq("status", query.status);
  if (query.stock !== "all") req = req.eq("stock_state", query.stock);
  if (query.q) {
    const term = `%${query.q}%`;
    req = req.or(`name.ilike.${term},sku.ilike.${term},option_name.ilike.${term}`);
  }

  const { data, error, count } = await req;
  if (error) throw new Error("PRODUCTS_LOAD_FAILED");
  return { rows: (data ?? []).map(normalize), total: count ?? 0 };
}

export async function getProduct(userId: string, productId: string): Promise<Product | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("products")
    .select(PRODUCT_COLUMNS)
    .eq("user_id", userId)
    .eq("id", productId)
    .maybeSingle();
  if (error) throw new Error("PRODUCT_LOAD_FAILED");
  return data ? normalize(data) : null;
}

export async function countProducts(userId: string): Promise<number> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("products")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId);
  if (error) throw new Error("PRODUCTS_COUNT_FAILED");
  return count ?? 0;
}

export async function listStockMovements(
  userId: string,
  opts: { productId?: string; limit?: number } = {},
): Promise<StockMovement[]> {
  const supabase = await createClient();
  let req = supabase
    .from("stock_movements")
    .select("id, product_id, quantity_delta, stock_after, reason, note, created_at, products(name, option_name)")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(opts.limit ?? 20);
  if (opts.productId) req = req.eq("product_id", opts.productId);
  const { data, error } = await req;
  if (error) throw new Error("MOVEMENTS_LOAD_FAILED");
  return (data ?? []).map((row) => ({
    ...(row as unknown as StockMovement),
    products: Array.isArray(row.products) ? (row.products[0] ?? null) : (row.products ?? null),
  }));
}

export type LinkedCoupangItem = {
  id: string;
  data_source: "mock" | "live";
  seller_product_id: string | null;
  vendor_item_id: string;
  item_name: string | null;
  option_name: string | null;
};

export async function listLinkedCoupangItems(userId: string, productId: string): Promise<LinkedCoupangItem[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("coupang_items")
    .select("id, data_source, seller_product_id, vendor_item_id, item_name, option_name")
    .eq("user_id", userId)
    .eq("product_id", productId);
  if (error) throw new Error("COUPANG_ITEMS_LOAD_FAILED");
  return (data ?? []) as LinkedCoupangItem[];
}

export type DashboardSummary = {
  productCount: number;
  activeCount: number;
  totalStock: number;
  outCount: number;
  lowCount: number;
  lowStockItems: Product[];
  activeProducts: Product[];
};

/**
 * Every product of the user. Pro has no product limit and the API returns
 * at most 1,000 rows per request, so this reads in pages.
 */
export async function listAllProducts(userId: string): Promise<Product[]> {
  const supabase = await createClient();
  const PAGE = 1000;
  const out: Product[] = [];
  for (let from = 0; from < 100_000; from += PAGE) {
    const { data, error } = await supabase
      .from("products")
      .select(PRODUCT_COLUMNS)
      .eq("user_id", userId)
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error("PRODUCTS_LOAD_FAILED");
    out.push(...(data ?? []).map(normalize));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

export async function getDashboardSummary(userId: string): Promise<DashboardSummary> {
  const rows = await listAllProducts(userId);
  const active = rows.filter((p) => p.status === "active");
  const lowStockItems = active
    .filter((p) => p.stock_state !== "ok")
    .sort((a, b) => a.current_stock - a.safety_stock - (b.current_stock - b.safety_stock))
    .slice(0, 8);
  return {
    productCount: rows.length,
    activeCount: active.length,
    totalStock: active.reduce((sum, p) => sum + Math.max(0, p.current_stock), 0),
    outCount: active.filter((p) => p.stock_state === "out").length,
    lowCount: active.filter((p) => p.stock_state === "low").length,
    lowStockItems,
    activeProducts: active,
  };
}
