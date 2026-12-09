import "server-only";
import { getProductSales, getSalesHistoryStart } from "@/lib/data/orders";
import { computeInventoryMetrics, historyDaysSince, type InventoryMetrics, SALES_WINDOW_DAYS } from "@/lib/inventory/calc";
import { detectSalesSpike, type SalesSpike, SPIKE_RECENT_DAYS } from "@/lib/inventory/spike";
import type { Product } from "@/lib/products/types";

export type Forecast = InventoryMetrics & {
  sales30d: number | null;
  historyDays: number;
  /** PHASE 9: sales spike (last 3 days vs usual); null when not spiking. */
  spike: SalesSpike | null;
};

/**
 * Forecast for each product from its last-30-day sales.
 * History starts at the earlier of: when the product was registered, or the
 * oldest period covered by a successful order sync. Without any order sync
 * there is no sales data (sales30d = null).
 */
export async function getForecasts(userId: string, products: Product[]): Promise<Map<string, Forecast>> {
  const now = new Date();
  const [sales, recent, historyStart] = await Promise.all([
    getProductSales(new Date(now.getTime() - SALES_WINDOW_DAYS * 86_400_000)),
    getProductSales(new Date(now.getTime() - SPIKE_RECENT_DAYS * 86_400_000)),
    getSalesHistoryStart(userId),
  ]);

  const out = new Map<string, Forecast>();
  for (const p of products) {
    const tracking = new Date(p.tracking_started_at);
    const start = historyStart && historyStart < tracking ? historyStart : tracking;
    const historyDays = historyDaysSince(start, now);
    const sales30d = historyStart ? (sales.get(p.id) ?? 0) : null;
    const metrics = computeInventoryMetrics({
      currentStock: p.current_stock,
      safetyStock: p.safety_stock,
      leadTimeDays: p.lead_time_days,
      sales30d,
      historyDays,
    });
    const spike =
      p.status === "active"
        ? detectSalesSpike({ sales3d: historyStart ? (recent.get(p.id) ?? 0) : null, sales30d, historyDays, currentStock: p.current_stock })
        : null;
    out.set(p.id, { ...metrics, sales30d, historyDays, spike });
  }
  return out;
}
