import { describe, expect, it } from "vitest";
import { afterFailure, AUTO_SYNC_MAX_FAILURES, isAutoSyncDue, nextAttempt } from "./auto-sync-policy";

describe("auto sync policy", () => {
  const now = new Date("2026-12-06T10:00:00Z");
  it("orders are due hourly, products daily", () => {
    expect(isAutoSyncDue("orders", null, now)).toBe(true);
    expect(isAutoSyncDue("orders", "2026-12-06T09:20:00Z", now)).toBe(false);
    expect(isAutoSyncDue("orders", "2026-12-06T09:05:00Z", now)).toBe(true);
    expect(isAutoSyncDue("products", "2026-12-06T00:00:00Z", now)).toBe(false);
    expect(isAutoSyncDue("products", "2026-12-05T10:00:00Z", now)).toBe(true);
  });
  it("first run is a schedule, later ones are retries with attempt numbers", () => {
    expect(nextAttempt(0)).toEqual({ trigger: "schedule", attempt: 1 });
    expect(nextAttempt(2)).toEqual({ trigger: "retry", attempt: 3 });
  });
  it("pauses after 3 consecutive failures", () => {
    expect(AUTO_SYNC_MAX_FAILURES).toBe(3);
    expect(afterFailure(0)).toEqual({ failures: 1, pause: false });
    expect(afterFailure(1)).toEqual({ failures: 2, pause: false });
    expect(afterFailure(2)).toEqual({ failures: 3, pause: true });
  });
});
