import { describe, expect, it } from "vitest";
import type { InventoryMetrics, InventoryStatus } from "@/lib/inventory/calc";
import type { Product } from "@/lib/products/types";
import { buildReorderRows, estimateCost, parseReorderFilter, summarizeReorder } from "./build";
import { CSV_BOM, csvCell, toCsv } from "./csv";

function product(id: string, over: Partial<Product> = {}): Product {
  return {
    id, name: `상품${id}`, sku: `SKU-${id}`, option_name: null, current_stock: 10, safety_stock: 2,
    lead_time_days: 7, unit_cost: 1000, sale_price: null, status: "active", stock_state: "ok",
    tracking_started_at: "2026-01-01T00:00:00Z", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
    ...over,
  };
}
function fc(status: InventoryStatus, qty: number | null, cover: number | null): InventoryMetrics {
  return { status, dailyAverage: 1, reorderPoint: 9, targetStock: 16, recommendedQty: qty, daysOfCover: cover };
}

describe("buildReorderRows", () => {
  const products = [product("a"), product("b"), product("c"), product("d"), product("e", { status: "inactive" }), product("f", { unit_cost: null })];
  const forecasts = new Map([
    ["a", fc("caution", 3, 12)],
    ["b", fc("reorder", 5, 6)],
    ["c", fc("stockout", 10, 1)],
    ["d", fc("ok", 0, 40)],
    ["e", fc("stockout", 9, 0)],
    ["f", fc("reorder", 4, 3)],
  ]);

  it("defaults to stockout + reorder, most urgent first, skips inactive", () => {
    const rows = buildReorderRows(products, forecasts, "needed");
    expect(rows.map((r) => r.product.id)).toEqual(["c", "f", "b"]);
  });
  it("can include caution or everything", () => {
    expect(buildReorderRows(products, forecasts, "with_caution").map((r) => r.product.id)).toEqual(["c", "f", "b", "a"]);
    expect(buildReorderRows(products, forecasts, "all")).toHaveLength(5);
  });
  it("computes cost and totals; unknown cost is counted separately", () => {
    const rows = buildReorderRows(products, forecasts, "needed");
    expect(rows[0].estimatedCost).toBe(10_000);
    expect(rows[1].estimatedCost).toBeNull();
    expect(summarizeReorder(rows)).toEqual({ products: 3, units: 19, cost: 15_000, missingCost: 1, lostRevenue: 0, missingPrice: 0 });
  });
  it("adds the stock-out loss per row and in the totals", () => {
    const low = [product("x", { current_stock: 2, sale_price: 5000 }), product("y", { current_stock: 0 })];
    const f = new Map([["x", fc("stockout", 14, 2)], ["y", fc("stockout", 16, 0)]]);
    const rows = buildReorderRows(low, f, "needed");
    // 1/day × 7 days: x lacks 5 → 25,000원; y lacks 7 but has no sale price
    expect(rows.find((r) => r.product.id === "x")?.loss).toEqual({ gapDays: 5, lostUnits: 5, lostRevenue: 25_000, lostProfit: 20_000 });
    expect(summarizeReorder(rows)).toMatchObject({ lostRevenue: 25_000, missingPrice: 1 });
  });
  it("parses filters safely", () => {
    expect(parseReorderFilter("all")).toBe("all");
    expect(parseReorderFilter("<script>")).toBe("needed");
    expect(parseReorderFilter(undefined)).toBe("needed");
    expect(estimateCost(1500.5, 3)).toBe(4502);
    expect(estimateCost(null, 3)).toBeNull();
  });
});

describe("csv", () => {
  it("neutralizes formula-looking text", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("-5")).toBe("'-5");
    expect(csvCell("@SUM")).toBe("'@SUM");
  });
  it("keeps numbers as numbers and quotes separators", () => {
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell(null)).toBe("");
  });
  it("starts with a BOM and uses CRLF", () => {
    expect(toCsv([["상품", 1]])).toBe(`${CSV_BOM}상품,1\r\n`);
  });
});
