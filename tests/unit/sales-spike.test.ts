import { describe, expect, it } from "vitest";
import {
  generateMockOrders,
  MOCK_VENDOR_SPIKE,
} from "@/lib/coupang/mock-orders";
import { MOCK_PRODUCTS } from "@/lib/coupang/mock";
import {
  detectSalesSpike,
  formatPerDay,
  formatRatio,
} from "@/lib/inventory/spike";
import {
  buildSalesSpikeEmail,
  spikeDaysLeft,
  spikeSummary,
} from "@/lib/notifications/spike-alert";

// The example from the plan: usual 2/day (54 in 27 days), last 3 days 15, stock 30.
const plan = { sales3d: 15, sales30d: 69, historyDays: 30, currentStock: 30 };

describe("detectSalesSpike", () => {
  it("matches the plan example", () => {
    const s = detectSalesSpike(plan)!;
    expect(s.usualDaily).toBe(2);
    expect(s.recentDaily).toBe(5);
    expect(s.ratio).toBe(2.5);
    expect(s.daysLeftNow).toBe(6); // 30 / 5
    expect(s.daysLeftUsual).toBe(15); // 30 / 2
  });

  it("needs at least twice the usual pace", () => {
    // usual 2/day, recent 3.67/day → 1.8x
    expect(detectSalesSpike({ ...plan, sales3d: 11, sales30d: 65 })).toBeNull();
    // exactly 2x: usual 2/day (54 in 27 days), recent 12 in 3 days = 4/day
    expect(
      detectSalesSpike({ ...plan, sales3d: 12, sales30d: 66 })?.ratio,
    ).toBe(2);
  });

  it("ignores small numbers (fewer than 5 units in 3 days)", () => {
    expect(
      detectSalesSpike({
        sales3d: 4,
        sales30d: 4,
        historyDays: 30,
        currentStock: 10,
      }),
    ).toBeNull();
    expect(
      detectSalesSpike({
        sales3d: 5,
        sales30d: 5,
        historyDays: 30,
        currentStock: 10,
      }),
    ).not.toBeNull();
  });

  it("treats 'barely sold before' as a spike without a ratio", () => {
    const s = detectSalesSpike({
      sales3d: 6,
      sales30d: 6,
      historyDays: 30,
      currentStock: 10,
    })!;
    expect(s.ratio).toBeNull();
    expect(s.daysLeftUsual).toBeNull();
    expect(s.daysLeftNow).toBe(5); // 10 / 2
  });

  it("needs 14 days of history and sales data", () => {
    expect(detectSalesSpike({ ...plan, historyDays: 13 })).toBeNull();
    expect(detectSalesSpike({ ...plan, sales3d: null })).toBeNull();
    expect(detectSalesSpike({ ...plan, sales30d: null })).toBeNull();
  });

  it("uses the shorter window while history is under 30 days", () => {
    // 20 days of history: usual = (39 - 15) / 17 ≈ 1.41/day
    const s = detectSalesSpike({ ...plan, sales30d: 39, historyDays: 20 })!;
    expect(s.usualDaily).toBeCloseTo(24 / 17);
    expect(s.ratio).toBeCloseTo(5 / (24 / 17));
  });

  it("handles zero or negative stock", () => {
    expect(detectSalesSpike({ ...plan, currentStock: 0 })!.daysLeftNow).toBe(0);
    expect(detectSalesSpike({ ...plan, currentStock: -3 })!.daysLeftNow).toBe(
      0,
    );
  });
});

describe("spike text", () => {
  it("formats numbers without trailing .0", () => {
    expect(formatRatio(2.5)).toBe("2.5배");
    expect(formatRatio(3)).toBe("3배");
    expect(formatPerDay(5)).toBe("하루 5개");
    expect(formatPerDay(4 / 3)).toBe("하루 1.3개");
  });

  it("summarizes the change and the days left", () => {
    const s = detectSalesSpike(plan)!;
    expect(spikeSummary(s)).toBe("평소 하루 2개 → 최근 하루 5개 (2.5배)");
    expect(spikeDaysLeft(s)).toBe(
      "지금 속도면 약 6일 후 품절 (평소 속도면 15일)",
    );
    expect(spikeDaysLeft({ ...s, daysLeftNow: 0 })).toContain("오늘 품절");
  });

  it("builds one e-mail, biggest jump first, with escaped names", () => {
    const a = {
      ...detectSalesSpike(plan)!,
      name: "티셔츠 <b>",
      optionName: "블랙",
      sku: "T-1",
      currentStock: 30,
    };
    const b = {
      ...detectSalesSpike({ ...plan, sales3d: 30, sales30d: 84 })!,
      name: "텀블러",
      optionName: null,
      sku: "U-1",
      currentStock: 30,
    };
    const mail = buildSalesSpikeEmail([a, b], "https://example.com");
    expect(mail.subject).toBe("[StockPilot] 판매 급증: 텀블러 외 1개");
    expect(mail.text.indexOf("텀블러")).toBeLessThan(
      mail.text.indexOf("티셔츠"),
    );
    expect(mail.text).toContain("추천 발주량은 최근 30일 평균");
    expect(mail.html).toContain("티셔츠 &lt;b&gt;");
    expect(mail.html).not.toContain("<b>");
    expect(() => buildSalesSpikeEmail([], "https://example.com")).toThrow();
  });
});

describe("mock spike seller", () => {
  const now = new Date("2026-12-06T03:00:00Z");
  const range = { from: new Date(now.getTime() - 30 * 86_400_000), to: now };
  const units = (vendorId: string, sinceDays: number) =>
    generateMockOrders(vendorId, range, now)
      .filter(
        (o) =>
          new Date(o.orderedAt).getTime() >=
          now.getTime() - sinceDays * 86_400_000,
      )
      .flatMap((o) => o.lines)
      .filter(
        (l) =>
          l.vendorItemId === MOCK_PRODUCTS[0].vendorItemId &&
          l.status !== "canceled" &&
          l.status !== "returned",
      )
      .reduce((sum, l) => sum + l.quantity - l.canceledQuantity, 0);

  it("makes the first option spike; a normal seller does not", () => {
    const spike = detectSalesSpike({
      sales3d: units(MOCK_VENDOR_SPIKE, 3),
      sales30d: units(MOCK_VENDOR_SPIKE, 30),
      historyDays: 30,
      currentStock: 30,
    });
    expect(spike).not.toBeNull();
    expect(
      detectSalesSpike({
        sales3d: units("A001", 3),
        sales30d: units("A001", 30),
        historyDays: 30,
        currentStock: 30,
      }),
    ).toBeNull();
  });
});
