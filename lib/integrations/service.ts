import "server-only";
import { getCoupangProvider } from "@/lib/coupang/provider";
import { COUPANG_MESSAGES, CoupangError } from "@/lib/coupang/errors";
import type { CoupangCredentials, ProviderLineChange } from "@/lib/coupang/types";
import { credentialContext, decryptSecret, encryptSecret } from "@/lib/crypto/credentials";
import { isUniqueViolation } from "@/lib/db-errors";
import { type CoupangMode, getCoupangMode, getCredentialsEncryptionKey } from "@/lib/env.server";
import { type ConnectionInput, KEY_VALID_DAYS } from "@/lib/integrations/validation";
import { checkStockAlerts } from "@/lib/notifications/service";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Coupang integration service. Runs ONLY on the server.
 *
 * Every function takes the userId of the signed-in user (from requireUser()).
 * The admin client bypasses RLS, so each query below filters by that userId.
 * Credentials are decrypted only in memory, only here, and never logged or
 * returned to callers.
 */

/**
 * `reason` on a failure tells automatic sync whether it counts as a failed
 * attempt: "busy" (another job of the same type is running) and
 * "not_ready" (not connected / keys unusable) do not.
 */
export type ServiceResult = { ok: true; message: string } | { ok: false; message: string; reason?: "busy" | "not_ready" };

type Status = "disconnected" | "checking" | "connected" | "auth_error" | "api_error";

const PROVIDER = "coupang";
const STALE_SYNC_MINUTES = 10;
const UPSERT_CHUNK = 500;

const MSG = {
  generic: "처리하지 못했습니다. 잠시 후 다시 시도해 주세요.",
  notConnected: "먼저 쿠팡 계정을 연결해 주세요.",
  keysRequired: "처음 연결할 때는 Access Key와 Secret Key를 모두 입력해 주세요.",
  modeChanged: "연동 방식(테스트/실제)이 바뀌었습니다. 키를 다시 입력해 연결해 주세요.",
  keyUnreadable: "저장된 키를 읽을 수 없습니다. 키를 다시 입력해 연결해 주세요.",
  syncRunning: "이미 상품 동기화가 진행 중입니다. 잠시 후 다시 확인해 주세요.",
  orderSyncRunning: "이미 주문 불러오기가 진행 중입니다. 잠시 후 다시 확인해 주세요.",
  connected: "쿠팡 연결에 성공했습니다.",
  disconnected: "쿠팡 연결을 해제했습니다. 저장된 키는 삭제되었습니다.",
};

type IntegrationRow = {
  id: string;
  mode: CoupangMode;
  status: Status;
  vendor_id: string | null;
  access_key_encrypted: string | null;
  secret_key_encrypted: string | null;
};

async function loadIntegration(userId: string): Promise<IntegrationRow | null> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("integrations")
    .select("id, mode, status, vendor_id, access_key_encrypted, secret_key_encrypted")
    .eq("user_id", userId)
    .eq("provider", PROVIDER)
    .maybeSingle();
  if (error) throw new Error(`INTEGRATION_LOAD_FAILED:${error.code}`);
  return data as IntegrationRow | null;
}

function decryptCredentials(userId: string, row: IntegrationRow): CoupangCredentials | null {
  if (!row.vendor_id || !row.access_key_encrypted || !row.secret_key_encrypted) return null;
  const { key } = getCredentialsEncryptionKey();
  try {
    return {
      vendorId: row.vendor_id,
      accessKey: decryptSecret(row.access_key_encrypted, key, credentialContext(userId, "access_key")),
      secretKey: decryptSecret(row.secret_key_encrypted, key, credentialContext(userId, "secret_key")),
    };
  } catch {
    return null;
  }
}

function statusForError(err: unknown): { status: Status; message: string } {
  if (err instanceof CoupangError) {
    return { status: err.kind === "auth" ? "auth_error" : "api_error", message: err.message };
  }
  return { status: "api_error", message: COUPANG_MESSAGES.api };
}

async function setStatus(userId: string, status: Status, lastError: string | null, extra: Record<string, unknown> = {}) {
  const admin = createAdminClient();
  const { error } = await admin
    .from("integrations")
    .update({ status, last_error: lastError, ...extra })
    .eq("user_id", userId)
    .eq("provider", PROVIDER);
  if (error) throw new Error(`INTEGRATION_UPDATE_FAILED:${error.code}`);
}

async function runConnectionTest(userId: string, mode: CoupangMode, credentials: CoupangCredentials): Promise<ServiceResult> {
  const testedAt = new Date().toISOString();
  try {
    await getCoupangProvider(mode).testConnection(credentials);
  } catch (err) {
    const { status, message } = statusForError(err);
    await setStatus(userId, status, message, { last_tested_at: testedAt });
    return { ok: false, message };
  }
  await setStatus(userId, "connected", null, { last_tested_at: testedAt });
  return { ok: true, message: MSG.connected };
}

/** Saves (encrypted) credentials, then tests them. Blank keys keep the saved ones. */
export async function saveAndTestConnection(userId: string, input: ConnectionInput): Promise<ServiceResult> {
  const mode = getCoupangMode();
  const existing = await loadIntegration(userId);
  const replacingKeys = input.accessKey !== "" && input.secretKey !== "";

  let credentials: CoupangCredentials | null;
  const row: Record<string, unknown> = {
    user_id: userId,
    provider: PROVIDER,
    mode,
    vendor_id: input.vendorId,
    status: "checking",
    last_error: null,
  };

  // Key expiry: the date the user entered, else (new keys only) an estimate of saved date + 180 days.
  if (input.keyExpiresAt) {
    row.key_expires_at = input.keyExpiresAt;
    row.key_expiry_estimated = false;
  } else if (replacingKeys) {
    row.key_expires_at = new Date(Date.now() + 9 * 3_600_000 + KEY_VALID_DAYS * 86_400_000).toISOString().slice(0, 10);
    row.key_expiry_estimated = true;
  }

  if (replacingKeys) {
    const { key, version } = getCredentialsEncryptionKey();
    row.access_key_encrypted = encryptSecret(input.accessKey, key, version, credentialContext(userId, "access_key"));
    row.secret_key_encrypted = encryptSecret(input.secretKey, key, version, credentialContext(userId, "secret_key"));
    row.encryption_key_version = version;
    credentials = { vendorId: input.vendorId, accessKey: input.accessKey, secretKey: input.secretKey };
  } else {
    if (!existing?.access_key_encrypted || !existing.secret_key_encrypted) return { ok: false, message: MSG.keysRequired };
    if (existing.mode !== mode) return { ok: false, message: MSG.modeChanged };
    const saved = decryptCredentials(userId, existing);
    if (!saved) return { ok: false, message: MSG.keyUnreadable };
    credentials = { ...saved, vendorId: input.vendorId };
  }

  const admin = createAdminClient();
  const { error } = await admin.from("integrations").upsert(row, { onConflict: "user_id,provider" });
  if (error) {
    console.error("[integrations] save failed", error.code);
    return { ok: false, message: MSG.generic };
  }
  return runConnectionTest(userId, mode, credentials);
}

/** Re-tests the saved credentials. */
export async function retestConnection(userId: string): Promise<ServiceResult> {
  const existing = await loadIntegration(userId);
  if (!existing || existing.status === "disconnected") return { ok: false, message: MSG.notConnected };
  if (existing.mode !== getCoupangMode()) return { ok: false, message: MSG.modeChanged };
  const credentials = decryptCredentials(userId, existing);
  if (!credentials) return { ok: false, message: MSG.keyUnreadable };
  await setStatus(userId, "checking", null);
  return runConnectionTest(userId, existing.mode, credentials);
}

/** Deletes the stored keys. Synced Coupang items and their links are kept. */
export async function disconnect(userId: string): Promise<ServiceResult> {
  const admin = createAdminClient();
  const { error } = await admin
    .from("integrations")
    .update({
      status: "disconnected",
      access_key_encrypted: null,
      secret_key_encrypted: null,
      encryption_key_version: null,
      last_error: null,
    })
    .eq("user_id", userId)
    .eq("provider", PROVIDER);
  if (error) {
    console.error("[integrations] disconnect failed", error.code);
    return { ok: false, message: MSG.generic };
  }
  return { ok: true, message: MSG.disconnected };
}

type JobType = SyncJobType;
export type SyncTrigger = "manual" | "schedule" | "retry";
export type SyncJobType = "products" | "orders";
type Trigger = SyncTrigger;
type JobContext = { admin: ReturnType<typeof createAdminClient>; mode: CoupangMode; credentials: CoupangCredentials };
type JobOutcome = { itemsProcessed: number; message: string };

/**
 * Shared sync job runner: checks the connection, records a sync_logs row
 * (one running job per type per user), runs `work`, and records the result.
 * Provider errors update the connection status; nothing secret is logged.
 */
async function runSyncJob(
  userId: string,
  jobType: JobType,
  trigger: Trigger,
  attempt: number,
  range: { from: Date; to: Date } | null,
  work: (ctx: JobContext) => Promise<JobOutcome>,
): Promise<ServiceResult> {
  const existing = await loadIntegration(userId);
  // api_error is usually temporary, so a sync (manual or a retry) may try again; a success sets "connected".
  if (!existing || (existing.status !== "connected" && existing.status !== "api_error")) {
    return { ok: false, message: MSG.notConnected, reason: "not_ready" };
  }
  if (existing.mode !== getCoupangMode()) return { ok: false, message: MSG.modeChanged, reason: "not_ready" };
  const credentials = decryptCredentials(userId, existing);
  if (!credentials) return { ok: false, message: MSG.keyUnreadable, reason: "not_ready" };

  const admin = createAdminClient();

  // A job that crashed may have left a "running" row behind; expire it.
  const staleBefore = new Date(Date.now() - STALE_SYNC_MINUTES * 60_000).toISOString();
  await admin
    .from("sync_logs")
    .update({ status: "failed", error_message: "시간 초과로 중단되었습니다.", finished_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("job_type", jobType)
    .eq("status", "running")
    .lt("started_at", staleBefore);

  // The partial unique index allows one running job of each type per user.
  const { data: log, error: logError } = await admin
    .from("sync_logs")
    .insert({
      user_id: userId,
      integration_id: existing.id,
      job_type: jobType,
      trigger_source: trigger,
      attempt: Math.max(1, Math.trunc(attempt)),
      status: "running",
      range_from: range?.from.toISOString() ?? null,
      range_to: range?.to.toISOString() ?? null,
    })
    .select("id")
    .single();
  if (logError) {
    if (isUniqueViolation(logError)) {
      return { ok: false, message: jobType === "orders" ? MSG.orderSyncRunning : MSG.syncRunning, reason: "busy" };
    }
    console.error("[integrations] sync log insert failed", logError.code);
    return { ok: false, message: MSG.generic };
  }

  const finish = (status: "success" | "failed", itemsProcessed: number, errorMessage: string | null) =>
    admin
      .from("sync_logs")
      .update({ status, items_processed: itemsProcessed, error_message: errorMessage, finished_at: new Date().toISOString() })
      .eq("id", log.id)
      .eq("user_id", userId);

  try {
    const outcome = await work({ admin, mode: existing.mode, credentials });
    await finish("success", outcome.itemsProcessed, null);
    await setStatus(userId, "connected", null, { last_synced_at: new Date().toISOString() });
    return { ok: true, message: outcome.message };
  } catch (err) {
    const isProviderError = err instanceof CoupangError;
    const { status, message } = isProviderError ? statusForError(err) : { status: "connected" as Status, message: MSG.generic };
    if (!isProviderError) console.error(`[integrations] ${jobType} sync failed`, err instanceof Error ? err.message : "unknown");
    await finish("failed", 0, message);
    if (isProviderError) await setStatus(userId, status, message);
    return { ok: false, message };
  }
}

const fmt = (n: number) => n.toLocaleString("ko-KR");

function chunks<T>(rows: T[], size = UPSERT_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

/**
 * Pulls the seller's options from the provider and upserts them into
 * coupang_items keyed by (user, data source, vendorItemId).
 * Existing links to products are never changed by a sync, and nothing is
 * linked automatically (product names are never used for matching).
 */
export function syncProducts(userId: string, trigger: Trigger = "manual", attempt = 1): Promise<ServiceResult> {
  return runSyncJob(userId, "products", trigger, attempt, null, async ({ admin, mode, credentials }) => {
    const items = await getCoupangProvider(mode).listProducts(credentials);
    const seenAt = new Date().toISOString();
    const rows = items.map((i) => ({
      user_id: userId,
      data_source: mode,
      seller_product_id: i.sellerProductId,
      vendor_item_id: i.vendorItemId,
      item_name: i.productName,
      option_name: i.optionName,
      last_seen_at: seenAt,
    }));
    for (const part of chunks(rows)) {
      const { error } = await admin.from("coupang_items").upsert(part, { onConflict: "user_id,data_source,vendor_item_id" });
      if (error) throw new Error(`COUPANG_ITEMS_UPSERT_FAILED:${error.code}`);
    }

    const { count } = await admin
      .from("coupang_items")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("data_source", mode)
      .is("product_id", null);
    const unlinked = count ?? 0;
    return {
      itemsProcessed: rows.length,
      message:
        `쿠팡 옵션 ${fmt(rows.length)}개를 불러왔습니다.` +
        (unlinked > 0 ? ` 아직 내 상품과 연결되지 않은 옵션이 ${fmt(unlinked)}개 있습니다.` : ""),
    };
  });
}

type StoredLine = { id: string; quantity: number; canceled_quantity: number; status: string; vendor_item_id: string; external_line_id: string; orders: { external_order_id: string } | { external_order_id: string }[] | null };

/**
 * Applies cancel / return changes to already-stored lines of the same order
 * and option. Cancel counts are spread over that option's lines (in line
 * order) and never lower what is already recorded. "returned" is never
 * turned back into "return_requested", and canceled lines are left alone.
 * Returns how many lines changed.
 */
export function planLineChanges(lines: StoredLine[], changes: ProviderLineChange[]) {
  const orderOf = (l: StoredLine) => (Array.isArray(l.orders) ? l.orders[0] : l.orders)?.external_order_id;
  const updates = new Map<string, { canceled_quantity?: number; status?: string }>();
  for (const c of changes) {
    const matching = lines
      .filter((l) => orderOf(l) === c.orderId && l.vendor_item_id === c.vendorItemId)
      .sort((a, b) => a.external_line_id.localeCompare(b.external_line_id));
    if (c.kind === "cancel") {
      let remaining = c.count;
      for (const l of matching) {
        const take = Math.min(l.quantity, remaining);
        remaining -= take;
        const next = Math.max(l.canceled_quantity, take);
        if (next !== l.canceled_quantity) {
          const u = { ...updates.get(l.id), canceled_quantity: next };
          if (next >= l.quantity) u.status = "canceled";
          updates.set(l.id, u);
        }
      }
    } else {
      for (const l of matching) {
        if (l.status === "canceled" || l.status === "returned" || l.status === c.kind) continue;
        updates.set(l.id, { ...updates.get(l.id), status: c.kind });
      }
    }
  }
  return updates;
}

async function applyLineChanges(
  admin: ReturnType<typeof createAdminClient>,
  userId: string,
  mode: CoupangMode,
  changes: ProviderLineChange[],
): Promise<number> {
  if (changes.length === 0) return 0;
  const orderIds = [...new Set(changes.map((c) => c.orderId))];
  const lines: StoredLine[] = [];
  for (const part of chunks(orderIds, 200)) {
    const { data, error } = await admin
      .from("order_items")
      .select("id, quantity, canceled_quantity, status, vendor_item_id, external_line_id, orders!inner(external_order_id, data_source)")
      .eq("user_id", userId)
      .eq("orders.data_source", mode)
      .in("orders.external_order_id", part);
    if (error) throw new Error(`ORDER_ITEMS_LOAD_FAILED:${error.code}`);
    lines.push(...((data ?? []) as unknown as StoredLine[]));
  }
  const updates = planLineChanges(lines, changes);
  for (const [id, values] of updates) {
    const { error } = await admin.from("order_items").update(values).eq("id", id).eq("user_id", userId);
    if (error) throw new Error(`ORDER_ITEMS_UPDATE_FAILED:${error.code}`);
  }
  return updates.size;
}

/** How far back each order sync looks (status changes such as returns arrive late). */
export const ORDER_SYNC_DAYS = 30;

/**
 * Pulls orders for the last ORDER_SYNC_DAYS days, upserts them (no buyer
 * personal data), then applies the stock rules in the database
 * (reconcile_order_stock: idempotent, one deduction per line).
 */
export function syncOrders(userId: string, trigger: Trigger = "manual", attempt = 1): Promise<ServiceResult> {
  const to = new Date();
  const from = new Date(to.getTime() - ORDER_SYNC_DAYS * 86_400_000);

  return runSyncJob(userId, "orders", trigger, attempt, { from, to }, async ({ admin, mode, credentials }) => {
    const orders = await getCoupangProvider(mode).listOrders(credentials, { from, to });

    // vendorItemId → coupang_items.id (the link key; names are never used).
    const { data: items, error: itemsError } = await admin
      .from("coupang_items")
      .select("id, vendor_item_id")
      .eq("user_id", userId)
      .eq("data_source", mode)
      .limit(20_000);
    if (itemsError) throw new Error(`COUPANG_ITEMS_LOAD_FAILED:${itemsError.code}`);
    const itemIdByVendorItem = new Map((items ?? []).map((i) => [i.vendor_item_id as string, i.id as string]));

    const syncedAt = new Date().toISOString();
    const orderIdByExternal = new Map<string, string>();
    for (const part of chunks(orders)) {
      const { data, error } = await admin
        .from("orders")
        .upsert(
          part.map((o) => ({
            user_id: userId,
            data_source: mode,
            external_order_id: o.orderId,
            ordered_at: o.orderedAt,
            raw_status: o.rawStatus,
            last_synced_at: syncedAt,
          })),
          { onConflict: "user_id,data_source,external_order_id" },
        )
        .select("id, external_order_id");
      if (error) throw new Error(`ORDERS_UPSERT_FAILED:${error.code}`);
      for (const row of data ?? []) orderIdByExternal.set(row.external_order_id as string, row.id as string);
    }

    let unknownOptionLines = 0;
    const lineRows = orders.flatMap((o) =>
      o.lines.map((l) => {
        const coupangItemId = itemIdByVendorItem.get(l.vendorItemId) ?? null;
        if (!coupangItemId) unknownOptionLines += 1;
        return {
          user_id: userId,
          order_id: orderIdByExternal.get(o.orderId)!,
          coupang_item_id: coupangItemId,
          external_line_id: l.lineId,
          vendor_item_id: l.vendorItemId,
          quantity: l.quantity,
          canceled_quantity: Math.max(0, Math.min(l.quantity, l.canceledQuantity)),
          status: l.status,
          raw_status: l.rawStatus,
          ordered_at: o.orderedAt,
        };
      }),
    );
    for (const part of chunks(lineRows)) {
      const { error } = await admin.from("order_items").upsert(part, { onConflict: "order_id,external_line_id" });
      if (error) throw new Error(`ORDER_ITEMS_UPSERT_FAILED:${error.code}`);
    }

    // Cancels / returns reported by a separate API (live provider); applied to stored lines only.
    const changes = await getCoupangProvider(mode).listOrderChanges(credentials, { from, to });
    const changedLines = await applyLineChanges(admin, userId, mode, changes);

    const { data: applied, error: reconcileError } = await admin.rpc("reconcile_order_stock", { p_user_id: userId });
    if (reconcileError) throw new Error(`RECONCILE_FAILED:${reconcileError.code}`);
    await checkStockAlerts(userId);

    const { count: unlinkedCount } = await admin
      .from("order_items")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .is("product_id", null)
      .gte("ordered_at", from.toISOString());

    const parts = [`주문 ${fmt(orders.length)}건을 불러왔고, 재고 변동 ${fmt(Number(applied ?? 0))}건을 반영했습니다.`];
    if (changedLines > 0) parts.push(`취소·반품 정보로 주문 ${fmt(changedLines)}줄을 갱신했습니다.`);
    if (unknownOptionLines > 0) {
      parts.push(`쿠팡 상품 목록에 없는 옵션의 주문이 ${fmt(unknownOptionLines)}건 있습니다. '상품 불러오기'를 먼저 실행해 주세요.`);
    } else if ((unlinkedCount ?? 0) > 0) {
      parts.push(`내 상품과 연결되지 않은 옵션의 주문 ${fmt(unlinkedCount ?? 0)}건은 재고에 반영되지 않았습니다.`);
    }
    return { itemsProcessed: lineRows.length, message: parts.join(" ") };
  });
}
