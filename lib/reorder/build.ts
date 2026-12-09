/**
 * Reorder list (pure, no I/O). Builds rows from products + forecasts,
 * filters by status and sorts by urgency.
 */
import { estimateStockoutLoss, type InventoryMetrics, type InventoryStatus, type StockoutLoss } from "@/lib/inventory/calc";
import type { SalesSpike } from "@/lib/inventory/spike";
import type { Product } from "@/lib/products/types";

/** Forecast plus the PHASE 9 sales spike, when the caller has it. */
export type ReorderForecast = InventoryMetrics & { spike?: SalesSpike | null };

export type ReorderFilter = "needed" | "with_caution" | "all";

export const REORDER_FILTERS: { value: ReorderFilter; label: string }[] = [
  { value: "needed", label: "발주 필요" },
  { value: "with_caution", label: "주의 포함" },
  { value: "all", label: "전체" },
];

export type ReorderRow = {
  product: Product;
  forecast: ReorderForecast;
  /** unit_cost × recommended quantity; null if either is unknown. */
  estimatedCost: number | null;
  /** Sales a stock-out may cost if ordered today; null without enough sales data. */
  loss: StockoutLoss | null;
};

const URGENCY: Record<InventoryStatus, number> = {
  stockout: 0,
  reorder: 1,
  caution: 2,
  insufficient_data: 3,
  ok: 4,
};

const INCLUDED: Record<ReorderFilter, InventoryStatus[]> = {
  needed: ["stockout", "reorder"],
  with_caution: ["stockout", "reorder", "caution"],
  all: ["stockout", "reorder", "caution", "insufficient_data", "ok"],
};

export function parseReorderFilter(value: string | undefined): ReorderFilter {
  return REORDER_FILTERS.some((f) => f.value === value) ? (value as ReorderFilter) : "needed";
}

export function estimateCost(unitCost: number | null, qty: number | null): number | null {
  if (unitCost === null || qty === null) return null;
  return Math.round(unitCost * qty);
}

export function lossOf(product: Product, forecast: InventoryMetrics): StockoutLoss | null {
  return estimateStockoutLoss({
    currentStock: product.current_stock,
    leadTimeDays: product.lead_time_days,
    dailyAverage: forecast.dailyAverage,
    salePrice: product.sale_price,
    unitCost: product.unit_cost,
  });
}

/**
 * Most urgent first: status, then fewer days of cover, then larger
 * recommended quantity, then name (stable, predictable order).
 */
export function buildReorderRows(
  products: Product[],
  forecasts: Map<string, ReorderForecast>,
  filter: ReorderFilter,
): ReorderRow[] {
  const allowed = new Set(INCLUDED[filter]);
  const rows: ReorderRow[] = [];
  for (const product of products) {
    if (product.status !== "active") continue;
    const forecast = forecasts.get(product.id);
    if (!forecast || !allowed.has(forecast.status)) continue;
    rows.push({ product, forecast, estimatedCost: estimateCost(product.unit_cost, forecast.recommendedQty), loss: lossOf(product, forecast) });
  }
  const cover = (r: ReorderRow) => r.forecast.daysOfCover ?? Number.POSITIVE_INFINITY;
  return rows.sort(
    (a, b) =>
      URGENCY[a.forecast.status] - URGENCY[b.forecast.status] ||
      cover(a) - cover(b) ||
      (b.forecast.recommendedQty ?? 0) - (a.forecast.recommendedQty ?? 0) ||
      a.product.name.localeCompare(b.product.name, "ko"),
  );
}

export type ReorderTotals = {
  products: number;
  units: number;
  cost: number;
  /** Rows with a recommended quantity but no unit cost (not in `cost`). */
  missingCost: number;
  /** Sum of lost sales (won) over rows that have a sale price. */
  lostRevenue: number;
  /** Rows that would lose sales but have no sale price (not in `lostRevenue`). */
  missingPrice: number;
};

export function summarizeReorder(rows: ReorderRow[]): ReorderTotals {
  let units = 0;
  let cost = 0;
  let missingCost = 0;
  let lostRevenue = 0;
  let missingPrice = 0;
  for (const r of rows) {
    if (r.loss && r.loss.lostUnits > 0) {
      if (r.loss.lostRevenue !== null) lostRevenue += r.loss.lostRevenue;
      else missingPrice += 1;
    }
    const qty = r.forecast.recommendedQty ?? 0;
    units += qty;
    if (r.estimatedCost !== null) cost += r.estimatedCost;
    else if (qty > 0) missingCost += 1;
  }
  return { products: rows.length, units, cost, missingCost, lostRevenue, missingPrice };
}
