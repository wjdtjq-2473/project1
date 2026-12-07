import "server-only";
import { usersWithFullAccess } from "@/lib/billing/access";
import { getCoupangMode } from "@/lib/env.server";
import {
  afterFailure,
  AUTO_SYNC_JOB_LABELS,
  AUTO_SYNC_MAX_FAILURES,
  type AutoSyncJob,
  isAutoSyncDue,
  nextAttempt,
} from "@/lib/integrations/auto-sync-policy";
import { type ServiceResult, syncOrders, syncProducts } from "@/lib/integrations/service";
import { createAdminClient } from "@/lib/supabase/admin";

/*
 * Automatic sync. Runs on the server only, with the admin client (RLS is
 * bypassed), so every query filters by user_id. The scheduler that calls
 * the cron endpoint is wired up in PHASE 8.
 */

type AutoRow = {
  user_id: string;
  auto_sync: boolean;
  auto_sync_failures: number;
  auto_sync_paused_at: string | null;
  last_order_synced_at: string | null;
  last_product_synced_at: string | null;
};

const AUTO_COLUMNS = "user_id, auto_sync, auto_sync_failures, auto_sync_paused_at, last_order_synced_at, last_product_synced_at";
const lastColumn = (job: AutoSyncJob) => (job === "orders" ? "last_order_synced_at" : "last_product_synced_at");

export type AutoRunResult = "success" | "failed" | "paused" | "skipped";

/**
 * One automatic run of `job` for one user, with failure counting.
 * The integration row is re-read so a stale batch list cannot override a
 * user who just turned automatic sync off.
 */
export async function runAutoSyncForUser(userId: string, job: AutoSyncJob): Promise<{ result: AutoRunResult; message: string }> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("integrations")
    .select(AUTO_COLUMNS)
    .eq("user_id", userId)
    .eq("provider", "coupang")
    .maybeSingle();
  if (error) throw new Error(`AUTO_SYNC_LOAD_FAILED:${error.code}`);
  const row = data as AutoRow | null;
  if (!row || !row.auto_sync) return { result: "skipped", message: "자동 동기화가 꺼져 있습니다." };
  if (row.auto_sync_paused_at) return { result: "skipped", message: "자동 동기화가 일시 중지되어 있습니다." };

  const { trigger, attempt } = nextAttempt(row.auto_sync_failures);
  const res: ServiceResult = job === "orders" ? await syncOrders(userId, trigger, attempt) : await syncProducts(userId, trigger, attempt);

  if (res.ok) {
    const { error: upErr } = await admin
      .from("integrations")
      .update({ auto_sync_failures: 0, [lastColumn(job)]: new Date().toISOString() })
      .eq("user_id", userId)
      .eq("provider", "coupang");
    if (upErr) console.error("[auto-sync] state update failed", upErr.code);
    return { result: "success", message: res.message };
  }
  // Another job running, or not connected: not a failed attempt.
  if (res.reason) return { result: "skipped", message: res.message };

  const next = afterFailure(row.auto_sync_failures);
  const { error: upErr } = await admin
    .from("integrations")
    .update({ auto_sync_failures: next.failures, ...(next.pause ? { auto_sync_paused_at: new Date().toISOString() } : {}) })
    .eq("user_id", userId)
    .eq("provider", "coupang");
  if (upErr) console.error("[auto-sync] state update failed", upErr.code);
  if (next.pause) {
    return {
      result: "paused",
      message: `${AUTO_SYNC_JOB_LABELS[job]} 자동 동기화가 ${AUTO_SYNC_MAX_FAILURES}번 연속 실패해 일시 중지했습니다. 원인을 확인한 뒤 다시 시작해 주세요.`,
    };
  }
  return { result: "failed", message: res.message };
}

export type BatchSummary = { job: AutoSyncJob; candidates: number; success: number; failed: number; paused: number; skipped: number; remaining: number };

/** Users per batch. The query is ordered oldest-first, so the rest are picked up next run. */
const BATCH_LIMIT = 200;

/**
 * Runs `job` for every user whose automatic sync is on, not paused, connected
 * in the current mode, and due. Sequential (gentle on the provider's rate
 * limits) and stops starting new users when the time budget is used up.
 */
export async function runScheduledSync(job: AutoSyncJob, budgetMs = 50_000): Promise<BatchSummary> {
  const started = Date.now();
  const admin = createAdminClient();
  const col = lastColumn(job);
  const { data, error } = await admin
    .from("integrations")
    .select(AUTO_COLUMNS)
    .eq("provider", "coupang")
    .in("status", ["connected", "api_error"])
    .eq("mode", getCoupangMode())
    .eq("auto_sync", true)
    .is("auto_sync_paused_at", null)
    .order(col, { ascending: true, nullsFirst: true })
    .limit(BATCH_LIMIT);
  if (error) throw new Error(`AUTO_SYNC_LIST_FAILED:${error.code}`);

  const now = new Date();
  const dueAll = ((data ?? []) as AutoRow[]).filter((r) => isAutoSyncDue(job, r[col], now));
  // Read-only (expired / canceled) and card-less accounts are not synced.
  const allowed = await usersWithFullAccess(dueAll.map((r) => r.user_id));
  const due = dueAll.filter((r) => allowed.has(r.user_id));
  const summary: BatchSummary = { job, candidates: due.length, success: 0, failed: 0, paused: 0, skipped: dueAll.length - due.length, remaining: 0 };

  for (let i = 0; i < due.length; i++) {
    if (Date.now() - started > budgetMs) {
      summary.remaining = due.length - i;
      break;
    }
    try {
      const { result } = await runAutoSyncForUser(due[i].user_id, job);
      summary[result] += 1;
    } catch (err) {
      // Our own error codes only; never user data.
      console.error("[auto-sync] run failed", err instanceof Error ? err.message.slice(0, 80) : "unknown");
      summary.failed += 1;
    }
  }
  return summary;
}
