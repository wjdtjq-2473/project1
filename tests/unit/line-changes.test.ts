import { describe, expect, it } from "vitest";
import { planLineChanges } from "@/lib/integrations/service";
import { connectionSchema, daysUntilExpiry } from "@/lib/integrations/validation";

const line = (id: string, ext: string, quantity: number, canceled = 0, status = "delivered") => ({
  id,
  quantity,
  canceled_quantity: canceled,
  status,
  vendor_item_id: "V1",
  external_line_id: ext,
  orders: { external_order_id: "O1" },
});

describe("planLineChanges (cancel / return API results)", () => {
  it("spreads a cancel count over the option's lines and marks full cancels", () => {
    const u = planLineChanges([line("a", "box1:V1", 2), line("b", "box2:V1", 3)], [{ orderId: "O1", vendorItemId: "V1", kind: "cancel", count: 3 }]);
    expect(Object.fromEntries(u)).toEqual({ a: { canceled_quantity: 2, status: "canceled" }, b: { canceled_quantity: 1 } });
  });

  it("never lowers an already recorded cancel and ignores other orders", () => {
    const u = planLineChanges([line("a", "1", 3, 2)], [
      { orderId: "O1", vendorItemId: "V1", kind: "cancel", count: 1 },
      { orderId: "O2", vendorItemId: "V1", kind: "cancel", count: 3 },
    ]);
    expect(u.size).toBe(0);
  });

  it("sets return states but never downgrades returned or touches canceled lines", () => {
    const u = planLineChanges(
      [line("a", "1", 1), line("b", "2", 1, 0, "returned"), line("c", "3", 1, 1, "canceled")],
      [{ orderId: "O1", vendorItemId: "V1", kind: "return_requested", count: 1 }],
    );
    expect(Object.fromEntries(u)).toEqual({ a: { status: "return_requested" } });
  });
});

describe("API key expiry date", () => {
  const base = { vendorId: "A00012345", accessKey: "", secretKey: "" };
  it("is optional and must be a real date within a year", () => {
    expect(connectionSchema.safeParse({ ...base, keyExpiresAt: "" }).success).toBe(true);
    const soon = new Date(Date.now() + 100 * 86_400_000 + 9 * 3_600_000).toISOString().slice(0, 10);
    expect(connectionSchema.safeParse({ ...base, keyExpiresAt: soon }).success).toBe(true);
    expect(connectionSchema.safeParse({ ...base, keyExpiresAt: "2026-02-30" }).success).toBe(false);
    expect(connectionSchema.safeParse({ ...base, keyExpiresAt: "2099-01-01" }).success).toBe(false);
    expect(connectionSchema.safeParse({ ...base, keyExpiresAt: "tomorrow" }).success).toBe(false);
  });
  it("counts days left in Korea time", () => {
    const now = new Date("2026-12-06T03:00:00Z"); // 12:00 KST
    expect(daysUntilExpiry("2026-12-20", now)).toBe(14);
    expect(daysUntilExpiry("2026-12-06", now)).toBe(0);
    expect(daysUntilExpiry("2026-12-05", now)).toBe(-1);
  });
});
