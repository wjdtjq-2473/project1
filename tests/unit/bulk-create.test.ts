import { describe, expect, it } from "vitest";
import { BULK_MAX_ROWS, parseBulkForm, skuForVendorItem } from "@/lib/products/bulk";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const shared = { safetyStock: "3", leadTimeDays: "7" };

describe("parseBulkForm", () => {
  it("reads stock and optional prices for picked options only", () => {
    const r = parseBulkForm({ ...shared, [`stock_${A}`]: "25", [`price_${A}`]: "15,000", [`cost_${A}`]: "", [`stock_${B}`]: "oops" }, [A]);
    expect(r).toEqual({ ok: true, safetyStock: 3, leadTimeDays: 7, rows: [{ itemId: A, stock: 25, salePrice: 15000, unitCost: null }] });
  });
  it("requires today's stock for every picked option, per field", () => {
    const r = parseBulkForm({ ...shared, [`stock_${A}`]: "", [`stock_${B}`]: "-1", [`price_${B}`]: "abc" }, [A, B]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.fieldErrors).sort()).toEqual([`price_${B}`, `stock_${A}`, `stock_${B}`].sort());
  });
  it("validates the shared values", () => {
    const r = parseBulkForm({ safetyStock: "", leadTimeDays: "999", [`stock_${A}`]: "1" }, [A]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.fieldErrors).sort()).toEqual(["leadTimeDays", "safetyStock"]);
  });
  it("rejects nothing picked, too many, or non-uuid ids", () => {
    expect(parseBulkForm(shared, []).ok).toBe(false);
    expect(parseBulkForm(shared, ["x' or 1=1"]).ok).toBe(false);
    const many = Array.from({ length: BULK_MAX_ROWS + 1 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    expect(parseBulkForm(shared, many).ok).toBe(false);
  });
  it("builds the SKU from the Coupang option id, never from the name", () => {
    expect(skuForVendorItem("70001234567")).toBe("CP-70001234567");
  });
});
