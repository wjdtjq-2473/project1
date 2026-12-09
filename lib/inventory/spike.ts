import { MIN_HISTORY_DAYS, SALES_WINDOW_DAYS } from "./calc";

/**
 * Sales spike (pure function, no I/O).
 *
 *   recent daily = units sold in the last 3 days (72 hours) / 3
 *   usual daily  = units sold in the rest of the 30-day window / its days
 *                  (the window is shorter while history is under 30 days)
 *
 * A product is "spiking" when ALL of these hold:
 *   - at least 14 days of sales history (same rule as the forecast)
 *   - at least 5 units sold in the last 3 days (so 1 → 2 sales is not a spike)
 *   - recent daily ≥ usual daily × 2, or it barely sold before (usual daily = 0)
 *
 * It is a signal to check the stock. The recommended order quantity still
 * uses the 30-day average, because a spike may be short-lived.
 */
export const SPIKE_RECENT_DAYS = 3;
export const SPIKE_RATIO = 2;
export const SPIKE_MIN_UNITS = 5;

export type SpikeInput = {
  /** Units sold in the last 3 days, or null when sales data is unavailable. */
  sales3d: number | null;
  /** Units sold in the last 30 days (includes the last 3 days). */
  sales30d: number | null;
  historyDays: number;
  currentStock: number;
};

export type SalesSpike = {
  recentUnits: number;
  recentDaily: number;
  usualDaily: number;
  /** recent ÷ usual; null when it barely sold before (usual = 0). */
  ratio: number | null;
  /** Whole days until stock runs out at the recent pace. */
  daysLeftNow: number;
  /** Whole days at the usual pace; null when usual = 0. */
  daysLeftUsual: number | null;
};

export function detectSalesSpike(input: SpikeInput): SalesSpike | null {
  if (input.sales3d === null || input.sales30d === null) return null;
  if (input.historyDays < MIN_HISTORY_DAYS) return null;

  const recentUnits = Math.max(0, input.sales3d);
  if (recentUnits < SPIKE_MIN_UNITS) return null;

  const usualDays = Math.min(SALES_WINDOW_DAYS, input.historyDays) - SPIKE_RECENT_DAYS;
  const usualUnits = Math.max(0, input.sales30d - recentUnits);
  const usualDaily = usualUnits / usualDays;
  const recentDaily = recentUnits / SPIKE_RECENT_DAYS;
  if (usualDaily > 0 && recentDaily < usualDaily * SPIKE_RATIO) return null;

  const stock = Math.max(0, Math.trunc(input.currentStock));
  return {
    recentUnits,
    recentDaily,
    usualDaily,
    ratio: usualDaily > 0 ? recentDaily / usualDaily : null,
    daysLeftNow: Math.floor(stock / recentDaily),
    daysLeftUsual: usualDaily > 0 ? Math.floor(stock / usualDaily) : null,
  };
}

/** "2.5배" (one decimal, no trailing .0). */
export function formatRatio(ratio: number): string {
  return `${Math.round(ratio * 10) / 10}배`;
}

/** "하루 2.3개" (one decimal, no trailing .0). */
export function formatPerDay(n: number): string {
  return `하루 ${Math.round(n * 10) / 10}개`;
}
