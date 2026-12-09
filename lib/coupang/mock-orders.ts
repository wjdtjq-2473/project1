import { MOCK_PRODUCTS } from "./mock";
import type { OrderLineStatus, OrderRange, ProviderOrder } from "./types";

/**
 * Deterministic test orders. The same seller and day always produce the
 * same orders, so re-syncing never creates duplicates, while statuses move
 * forward as days pass (paid → preparing → shipping → delivered), with a
 * few cancellations and returns. Times are in Korea time (UTC+9).
 */

const DAY_MS = 86_400_000;
const KST_OFFSET_MS = 9 * 3_600_000;

// Average orders per day for each mock option (by index in MOCK_PRODUCTS).
const DAILY_RATE = [1.6, 1.1, 0.7, 0.9, 0.4, 0.25];

/**
 * Test seller whose first option sells 4× faster in the last 3 days plus
 * today (relative to "now"), to try the PHASE 9 sales spike alert. Other
 * sellers are unchanged. Because the spike follows "now", a later sync of
 * this seller may not reproduce the same orders; it is for trying only.
 */
export const MOCK_VENDOR_SPIKE = "MOCK-SPIKE";
const SPIKE_MULTIPLIER = 4;
const SPIKE_DAYS = 3;

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32 PRNG: small, fast, deterministic. */
function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Status of a line `ageDays` after it was ordered. `roll` is fixed per line. */
export function mockLineStatus(ageDays: number, roll: number): OrderLineStatus {
  if (roll < 0.06) return ageDays >= 0.25 ? "canceled" : "paid"; // canceled within hours
  if (ageDays < 1) return "paid";
  if (ageDays < 2) return "preparing";
  if (ageDays < 4) return "shipping";
  if (roll > 0.96) {
    if (ageDays >= 10) return "returned";
    if (ageDays >= 6) return "return_requested";
  }
  return "delivered";
}

const RAW_STATUS: Record<OrderLineStatus, string> = {
  paid: "MOCK_PAID",
  preparing: "MOCK_PREPARING",
  shipping: "MOCK_SHIPPING",
  delivered: "MOCK_DELIVERED",
  canceled: "MOCK_CANCELED",
  return_requested: "MOCK_RETURN_REQUESTED",
  returned: "MOCK_RETURNED",
};

/** Korea-time calendar day key, e.g. "20261206". */
function kstDayKey(ms: number) {
  return new Date(ms + KST_OFFSET_MS).toISOString().slice(0, 10).replaceAll("-", "");
}

/** Start of the Korea-time day containing `ms`, as epoch ms. */
function kstDayStart(ms: number) {
  return Math.floor((ms + KST_OFFSET_MS) / DAY_MS) * DAY_MS - KST_OFFSET_MS;
}

export function generateMockOrders(vendorId: string, range: OrderRange, now: Date = new Date()): ProviderOrder[] {
  const orders: ProviderOrder[] = [];
  const end = Math.min(range.to.getTime(), now.getTime());
  const spikeFrom = vendorId === MOCK_VENDOR_SPIKE ? kstDayStart(now.getTime()) - SPIKE_DAYS * DAY_MS : Infinity;

  for (let day = kstDayStart(range.from.getTime()); day < end; day += DAY_MS) {
    const key = kstDayKey(day);
    const next = rng(hash(`${vendorId}:${key}`));
    let n = 0;
    MOCK_PRODUCTS.forEach((product, index) => {
      // Number of orders this day: rate split into whole + fractional chance.
      const rate = (DAILY_RATE[index] ?? 0.3) * (index === 0 && day >= spikeFrom ? SPIKE_MULTIPLIER : 1);
      const count = Math.floor(rate) + (next() < rate - Math.floor(rate) ? 1 : 0);
      for (let k = 0; k < count; k++) {
        const orderedAt = day + Math.floor(next() * DAY_MS);
        const quantity = next() < 0.8 ? 1 : next() < 0.7 ? 2 : 3;
        const roll = next();
        if (orderedAt < range.from.getTime() || orderedAt >= end) continue;
        const ageDays = (now.getTime() - orderedAt) / DAY_MS;
        const status = mockLineStatus(ageDays, roll);
        // Some multi-unit orders get one unit canceled a day later (partial cancel).
        const canceledQuantity = status === "canceled" ? quantity : quantity >= 2 && roll < 0.2 && ageDays >= 1 ? 1 : 0;
        n += 1;
        orders.push({
          orderId: `MOCK-O-${key}-${String(n).padStart(3, "0")}`,
          orderedAt: new Date(orderedAt).toISOString(),
          rawStatus: RAW_STATUS[status],
          lines: [{ lineId: "1", vendorItemId: product.vendorItemId, quantity, canceledQuantity, status, rawStatus: RAW_STATUS[status] }],
        });
      }
    });
  }
  return orders.sort((a, b) => a.orderedAt.localeCompare(b.orderedAt));
}
