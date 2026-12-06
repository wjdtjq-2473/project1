/**
 * Automatic sync rules (pure, no I/O) so they can be unit tested.
 *
 * - Orders: every hour. Products: once a day.
 * - A failed run is retried at the next scheduled run, logged as "retry"
 *   with its attempt number.
 * - After AUTO_SYNC_MAX_FAILURES consecutive failures, automatic sync is
 *   paused until the user resumes it. A success resets the counter.
 */
export const AUTO_SYNC_MAX_FAILURES = 3;

export type AutoSyncJob = "orders" | "products";

/** Minimum gap between automatic runs. A little under the schedule, so an hourly cron that fires a bit early still runs. */
export const AUTO_SYNC_MIN_GAP_MS: Record<AutoSyncJob, number> = {
  orders: 50 * 60_000,
  products: 23 * 3_600_000,
};

export const AUTO_SYNC_JOB_LABELS: Record<AutoSyncJob, string> = { orders: "주문", products: "상품" };

export function isAutoSyncDue(job: AutoSyncJob, lastSyncedAt: string | null, now: Date = new Date()): boolean {
  if (!lastSyncedAt) return true;
  const last = new Date(lastSyncedAt).getTime();
  if (!Number.isFinite(last)) return true;
  return now.getTime() - last >= AUTO_SYNC_MIN_GAP_MS[job];
}

/** Trigger and attempt number for the next automatic run. */
export function nextAttempt(failures: number): { trigger: "schedule" | "retry"; attempt: number } {
  const f = Math.max(0, Math.trunc(failures));
  return f === 0 ? { trigger: "schedule", attempt: 1 } : { trigger: "retry", attempt: f + 1 };
}

/** New failure state after a counted failure. */
export function afterFailure(failures: number): { failures: number; pause: boolean } {
  const next = Math.max(0, Math.trunc(failures)) + 1;
  return { failures: next, pause: next >= AUTO_SYNC_MAX_FAILURES };
}
