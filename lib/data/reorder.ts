import "server-only";
import { getForecasts } from "@/lib/data/inventory";
import { listAllProducts } from "@/lib/data/products";
import { buildReorderRows, type ReorderFilter } from "@/lib/reorder/build";

/** Reorder rows for the signed-in user (RLS-scoped queries). */
export async function getReorderRows(userId: string, filter: ReorderFilter) {
  const products = (await listAllProducts(userId)).filter((p) => p.status === "active");
  const forecasts = await getForecasts(userId, products);
  const hasSalesData = [...forecasts.values()].some((f) => f.sales30d !== null);
  return { rows: buildReorderRows(products, forecasts, filter), activeCount: products.length, hasSalesData };
}
