import { describe, expect, it } from "vitest";
import { computeInventoryMetrics, estimateStockoutLoss, historyDaysSince } from "@/lib/inventory/calc";

const base = { currentStock: 100, safetyStock: 10, leadTimeDays: 7, sales30d: 60, historyDays: 30 };

describe("computeInventoryMetrics", () => {
  it("applies the formulas from the spec", () => {
    // daily = 60/30 = 2; reorder = 2*7+10 = 24; target = 2*(7+7)+10 = 38
    const m = computeInventoryMetrics(base);
    expect(m.dailyAverage).toBe(2);
    expect(m.reorderPoint).toBe(24);
    expect(m.targetStock).toBe(38);
    expect(m.recommendedQty).toBe(0); // 38 - 100 < 0
    expect(m.daysOfCover).toBe(50);
    expect(m.status).toBe("ok");
  });

  it("recommends the gap to the target stock", () => {
    const m = computeInventoryMetrics({ ...base, currentStock: 20 });
    expect(m.recommendedQty).toBe(18); // 38 - 20
    expect(m.status).toBe("reorder"); // 20 <= 24
  });

  it("rounds fractional forecasts up (never under-orders)", () => {
    // daily = 10/30 = 0.333..; reorder = 0.333*5+3 = 4.67 -> 5; target = 0.333*12+3 = 7
    const m = computeInventoryMetrics({ currentStock: 6, safetyStock: 3, leadTimeDays: 5, sales30d: 10, historyDays: 30 });
    expect(m.reorderPoint).toBe(5);
    expect(m.targetStock).toBe(7);
    expect(m.recommendedQty).toBe(1);
  });

  it("is 'caution' when stock runs out within lead time + 7 days but above reorder point", () => {
    // daily 2, reorder 24, cover = 26/2 = 13 <= 14
    expect(computeInventoryMetrics({ ...base, currentStock: 26 }).status).toBe("caution");
    // cover = 30/2 = 15 > 14
    expect(computeInventoryMetrics({ ...base, currentStock: 30 }).status).toBe("ok");
  });

  it("is 'stockout' at or below safety stock, even without sales data", () => {
    expect(computeInventoryMetrics({ ...base, currentStock: 10 }).status).toBe("stockout");
    expect(computeInventoryMetrics({ ...base, currentStock: 0, sales30d: null }).status).toBe("stockout");
    expect(computeInventoryMetrics({ ...base, currentStock: -3, sales30d: 0 }).status).toBe("stockout");
  });

  it("reports insufficient data instead of a forecast", () => {
    for (const patch of [{ sales30d: null }, { sales30d: 0 }, { historyDays: 13 }]) {
      const m = computeInventoryMetrics({ ...base, ...patch });
      expect(m.status).toBe("insufficient_data");
      expect(m.recommendedQty).toBeNull();
      expect(m.daysOfCover).toBeNull();
    }
    expect(computeInventoryMetrics({ ...base, historyDays: 14 }).status).toBe("ok");
  });

  it("handles zero lead time and zero safety stock", () => {
    const m = computeInventoryMetrics({ currentStock: 5, safetyStock: 0, leadTimeDays: 0, sales30d: 30, historyDays: 30 });
    expect(m.reorderPoint).toBe(0);
    expect(m.targetStock).toBe(7);
    expect(m.recommendedQty).toBe(2);
    expect(m.status).toBe("caution"); // cover 5 <= 7
  });
});

describe("historyDaysSince", () => {
  it("counts whole days and never goes negative", () => {
    const now = new Date("2026-12-31T00:00:00Z");
    expect(historyDaysSince(new Date("2026-12-01T00:00:00Z"), now)).toBe(30);
    expect(historyDaysSince(new Date("2027-01-05T00:00:00Z"), now)).toBe(0);
  });
});

describe("estimateStockoutLoss", () => {
  const base = { currentStock: 4, leadTimeDays: 7, dailyAverage: 2, salePrice: 15000, unitCost: 9000 };
  it("counts units that run out before a new order arrives", () => {
    // need 2 × 7 = 14, have 4 → 10 lost over 5 days
    expect(estimateStockoutLoss(base)).toEqual({ gapDays: 5, lostUnits: 10, lostRevenue: 150000, lostProfit: 60000 });
  });
  it("is zero when the stock lasts through the lead time", () => {
    expect(estimateStockoutLoss({ ...base, currentStock: 20 })).toEqual({ gapDays: 0, lostUnits: 0, lostRevenue: 0, lostProfit: 0 });
  });
  it("treats negative stock (oversold) as zero on hand", () => {
    expect(estimateStockoutLoss({ ...base, currentStock: -3 })?.lostUnits).toBe(14);
  });
  it("shows no money without a sale price, and no profit without a cost", () => {
    expect(estimateStockoutLoss({ ...base, salePrice: null })).toMatchObject({ lostUnits: 10, lostRevenue: null, lostProfit: null });
    expect(estimateStockoutLoss({ ...base, unitCost: null })).toMatchObject({ lostRevenue: 150000, lostProfit: null });
    expect(estimateStockoutLoss({ ...base, unitCost: 20000 })?.lostProfit).toBe(0);
  });
  it("makes no estimate without a daily average", () => {
    expect(estimateStockoutLoss({ ...base, dailyAverage: null })).toBeNull();
    expect(estimateStockoutLoss({ ...base, dailyAverage: 0 })).toBeNull();
  });
  it("rounds fractional daily averages", () => {
    // 0.5/day × 10 days = 5 needed, 2 on hand → 3 lost, 6 days without stock
    expect(estimateStockoutLoss({ currentStock: 2, leadTimeDays: 10, dailyAverage: 0.5, salePrice: 1000, unitCost: null })).toEqual({ gapDays: 6, lostUnits: 3, lostRevenue: 3000, lostProfit: null });
  });
});
