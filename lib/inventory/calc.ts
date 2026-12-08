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

export type StockoutLoss = {
  /** Days without stock if an order is placed today (arrives after the lead time). */
  gapDays: number;
  /** Units that could not be sold in those days (rounded). */
  lostUnits: number;
  /** lostUnits × sale price; null when no sale price was entered. */
  lostRevenue: number | null;
  /** lostUnits × (sale price − unit cost); null unless both prices are entered. */
  lostProfit: number | null;
};

/**
 * Rough money a stock-out may cost if the seller orders today:
 *
 *   needed during the lead time = daily average × lead time
 *   lost units                  = max(0, needed − current stock)
 *   lost revenue                = lost units × sale price
 *   lost profit                 = lost units × max(0, sale price − unit cost)
 *
 * Returns null when there is no trustworthy daily average (not enough sales
 * data): no guess is shown then. Safety stock is ignored on purpose — it is
 * a buffer, not a sale.
 */
export function estimateStockoutLoss(input: {
  currentStock: number;
  leadTimeDays: number;
  dailyAverage: number | null;
  salePrice: number | null;
  unitCost: number | null;
}): StockoutLoss | null {
  const daily = input.dailyAverage;
  if (daily === null || !Number.isFinite(daily) || daily <= 0) return null;
  const leadTime = Math.max(0, Math.trunc(input.leadTimeDays));
  const onHand = Math.max(0, Math.trunc(input.currentStock));
  const lostUnits = Math.max(0, Math.round(daily * leadTime - onHand));
  const gapDays = lostUnits === 0 ? 0 : Math.min(leadTime, Math.ceil(lostUnits / daily));
  const price = input.salePrice !== null && input.salePrice > 0 ? input.salePrice : null;
  const lostRevenue = price === null ? null : Math.round(lostUnits * price);
  const lostProfit = price === null || input.unitCost === null ? null : Math.round(lostUnits * Math.max(0, price - input.unitCost));
  return { gapDays, lostUnits, lostRevenue, lostProfit };
}
