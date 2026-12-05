/**
 * Inventory forecasting formulas (pure functions, no I/O).
 *
 *   daily average   = sales in last 30 days / 30
 *   reorder point   = daily average × lead time + safety stock
 *   target stock    = daily average × (lead time + 7) + safety stock
 *   recommended qty = max(0, target stock − current stock)
 *
 * Status precedence (first match wins):
 *   stockout          current ≤ safety stock        (needs no sales data)
 *   insufficient_data < 14 days of history, or no sales in 30 days
 *   reorder           current ≤ reorder point
 *   caution           days of cover ≤ lead time + 7
 *   ok                otherwise
 */
export const SALES_WINDOW_DAYS = 30;
export const REVIEW_PERIOD_DAYS = 7;
export const MIN_HISTORY_DAYS = 14;

export type InventoryStatus = "ok" | "caution" | "reorder" | "stockout" | "insufficient_data";

export const STATUS_LABELS: Record<InventoryStatus, string> = {
  ok: "정상",
  caution: "주의",
  reorder: "발주 필요",
  stockout: "재고 부족",
  insufficient_data: "데이터 부족",
};

export type InventoryInput = {
  currentStock: number;
  safetyStock: number;
  leadTimeDays: number;
  /** Units sold in the last 30 days, or null when sales data is unavailable. */
  sales30d: number | null;
  /** Days of sales history available for this item. */
  historyDays: number;
};

export type InventoryMetrics = {
  status: InventoryStatus;
  /** Forecast values are null when there is not enough data to trust them. */
  dailyAverage: number | null;
  reorderPoint: number | null;
  targetStock: number | null;
  recommendedQty: number | null;
  /** Whole days until stock runs out at the current pace. */
  daysOfCover: number | null;
};

export function computeInventoryMetrics(input: InventoryInput): InventoryMetrics {
  const currentStock = Math.trunc(input.currentStock);
  const safetyStock = Math.max(0, Math.trunc(input.safetyStock));
  const leadTime = Math.max(0, Math.trunc(input.leadTimeDays));

  const hasEnoughData =
    input.sales30d !== null && input.sales30d > 0 && input.historyDays >= MIN_HISTORY_DAYS;

  if (!hasEnoughData) {
    return {
      status: currentStock <= safetyStock ? "stockout" : "insufficient_data",
      dailyAverage: null,
      reorderPoint: null,
      targetStock: null,
      recommendedQty: null,
      daysOfCover: null,
    };
  }

  const dailyAverage = input.sales30d! / SALES_WINDOW_DAYS;
  const reorderPoint = Math.ceil(dailyAverage * leadTime + safetyStock);
  const targetStock = Math.ceil(dailyAverage * (leadTime + REVIEW_PERIOD_DAYS) + safetyStock);
  const recommendedQty = Math.max(0, targetStock - currentStock);
  const daysOfCover = Math.max(0, Math.floor(currentStock / dailyAverage));

  let status: InventoryStatus;
  if (currentStock <= safetyStock) status = "stockout";
  else if (currentStock <= reorderPoint) status = "reorder";
  else if (daysOfCover <= leadTime + REVIEW_PERIOD_DAYS) status = "caution";
  else status = "ok";

  return { status, dailyAverage, reorderPoint, targetStock, recommendedQty, daysOfCover };
}

/** Whole days between `since` and `now` (never negative). */
export function historyDaysSince(since: Date, now: Date = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - since.getTime()) / 86_400_000));
}
