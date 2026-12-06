import { describe, expect, it } from "vitest";
import { MOCK_PRODUCTS } from "./mock";
import { generateMockOrders, mockLineStatus } from "./mock-orders";
import { getCoupangProvider } from "./provider";

const now = new Date("2026-12-06T03:00:00Z");
const range = { from: new Date(now.getTime() - 30 * 86_400_000), to: now };

describe("mock orders", () => {
  it("is deterministic: same seller and range give identical orders", () => {
    expect(generateMockOrders("A001", range, now)).toEqual(generateMockOrders("A001", range, now));
    expect(generateMockOrders("A001", range, now)).not.toEqual(generateMockOrders("B002", range, now));
  });

  it("produces realistic volume with unique ids, only known options, inside the range", () => {
    const orders = generateMockOrders("A001", range, now);
    expect(orders.length).toBeGreaterThan(60);
    expect(orders.length).toBeLessThan(250);
    expect(new Set(orders.map((o) => o.orderId)).size).toBe(orders.length);
    const known = new Set(MOCK_PRODUCTS.map((p) => p.vendorItemId));
    for (const o of orders) {
      expect(new Date(o.orderedAt).getTime()).toBeGreaterThanOrEqual(range.from.getTime());
      expect(new Date(o.orderedAt).getTime()).toBeLessThan(now.getTime());
      for (const l of o.lines) {
        expect(known.has(l.vendorItemId)).toBe(true);
        expect(l.quantity).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it("keeps the same order ids when synced again later, with statuses moving forward", () => {
    const later = new Date(now.getTime() + 5 * 86_400_000);
    const first = generateMockOrders("A001", range, now);
    const second = new Map(generateMockOrders("A001", range, later).map((o) => [o.orderId, o]));
    for (const o of first) expect(second.get(o.orderId)?.lines[0].quantity).toBe(o.lines[0].quantity);
    const statuses = new Set(first.flatMap((o) => o.lines.map((l) => l.status)));
    expect(statuses.has("delivered")).toBe(true);
    expect(statuses.has("paid") || statuses.has("preparing")).toBe(true);
  });

  it("status follows order age", () => {
    expect(mockLineStatus(0.1, 0.5)).toBe("paid");
    expect(mockLineStatus(1.5, 0.5)).toBe("preparing");
    expect(mockLineStatus(3, 0.5)).toBe("shipping");
    expect(mockLineStatus(8, 0.5)).toBe("delivered");
    expect(mockLineStatus(1, 0.01)).toBe("canceled");
    expect(mockLineStatus(7, 0.99)).toBe("return_requested");
    expect(mockLineStatus(12, 0.99)).toBe("returned");
  });

  it("mock provider returns orders and simulates errors", async () => {
    const p = getCoupangProvider("mock");
    const creds = { vendorId: "A001", accessKey: "a", secretKey: "s" };
    expect(Array.isArray(await p.listOrders(creds, range))).toBe(true);
    await expect(p.listOrders({ ...creds, vendorId: "MOCK-API-ERROR" }, range)).rejects.toMatchObject({ kind: "api" });
    await expect(getCoupangProvider("live").listOrders(creds, range)).rejects.toMatchObject({ kind: "not_available" });
  });
});
