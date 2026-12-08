"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { writeBlockedMessage } from "@/lib/billing/access";
import { type FormState, toFieldErrors } from "@/lib/auth/validation";
import { getCoupangMode, isIntegrationConfigured } from "@/lib/env.server";
import { runAutoSyncForUser } from "@/lib/integrations/auto-sync";
import { disconnect, retestConnection, saveAndTestConnection, syncOrders, syncProducts } from "@/lib/integrations/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { connectionSchema, PURGE_CONFIRM_WORD, uuidSchema } from "@/lib/integrations/validation";
import { checkStockAlerts } from "@/lib/notifications/service";
import { createClient } from "@/lib/supabase/server";

const NOT_CONFIGURED = "서버 설정이 완료되지 않아 쿠팡 연동을 사용할 수 없습니다. 설정 안내를 확인해 주세요.";
const GENERIC_ERROR = "처리하지 못했습니다. 잠시 후 다시 시도해 주세요.";

function revalidateIntegrationViews() {
  revalidatePath("/integrations");
  revalidatePath("/dashboard");
}

function toState(result: { ok: boolean; message: string }): FormState {
  return { status: result.ok ? "success" : "error", message: result.message };
}

/** Wraps a service call so unexpected errors become a generic message (no details leak). */
async function guarded(label: string, fn: () => Promise<FormState>): Promise<FormState> {
  try {
    return await fn();
  } catch (err) {
    // Log only our own error codes (e.g. "INTEGRATION_LOAD_FAILED:42501"), never free text.
    const code = err instanceof Error && /^[A-Z_]+(:[A-Za-z0-9_]+)?$/.test(err.message) ? err.message : err instanceof Error ? err.name : "unknown";
    console.error(`[integrations] ${label} failed`, code);
    return { status: "error", message: GENERIC_ERROR };
  }
}

export async function connectAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const blocked = await writeBlockedMessage(user.id);
  if (blocked) return { status: "error", message: blocked };
  // Read only the expected fields. Keys are never echoed back in `values`.
  const raw = {
    vendorId: String(formData.get("vendorId") ?? ""),
    accessKey: String(formData.get("accessKey") ?? ""),
    secretKey: String(formData.get("secretKey") ?? ""),
    keyExpiresAt: String(formData.get("keyExpiresAt") ?? ""),
  };
  const values = { vendorId: raw.vendorId, keyExpiresAt: raw.keyExpiresAt };
  if (!isIntegrationConfigured()) return { status: "error", message: NOT_CONFIGURED, values };

  const parsed = connectionSchema.safeParse(raw);
  if (!parsed.success) return { status: "error", fieldErrors: toFieldErrors(parsed.error), values };

  const state = await guarded("connect", async () => toState(await saveAndTestConnection(user.id, parsed.data)));
  if (state.status !== "success") {
    revalidateIntegrationViews();
    return { ...state, values };
  }

  // Onboarding: bring in the options and the last 30 days of orders right
  // away. A failure here does not undo the connection; the buttons below
  // (or auto sync) can run them again.
  const products = await guarded("sync after connect", async () => toState(await syncProducts(user.id, "manual")));
  const orders =
    products.status === "success" ? await guarded("order sync after connect", async () => toState(await syncOrders(user.id, "manual"))) : null;
  revalidateIntegrationViews();
  revalidatePath("/orders");
  revalidatePath("/inventory");
  revalidatePath("/products", "layout");

  if (products.status === "success" && orders?.status === "success") {
    const { count } = await (await createClient())
      .from("coupang_items")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("data_source", getCoupangMode())
      .is("product_id", null);
    if ((count ?? 0) > 0) redirect("/integrations/bulk?notice=connected");
    return { status: "success", message: `${state.message} 상품과 최근 30일 주문도 불러왔습니다.`, values };
  }
  return {
    status: "success",
    message: `${state.message} 다만 상품·주문을 바로 불러오지 못했습니다. 아래 '1. 상품 불러오기', '2. 주문 불러오기'를 눌러 주세요.`,
    values,
  };
}

export async function testConnectionAction(): Promise<FormState> {
  const user = await requireUser();
  const blocked = await writeBlockedMessage(user.id);
  if (blocked) return { status: "error", message: blocked };
  if (!isIntegrationConfigured()) return { status: "error", message: NOT_CONFIGURED };
  const state = await guarded("test", async () => toState(await retestConnection(user.id)));
  revalidateIntegrationViews();
  return state;
}

export async function disconnectAction(): Promise<FormState> {
  const user = await requireUser();
  if (!isIntegrationConfigured()) return { status: "error", message: NOT_CONFIGURED };
  const state = await guarded("disconnect", async () => toState(await disconnect(user.id)));
  revalidateIntegrationViews();
  // The disconnect button disappears once disconnected, so report via the URL.
  if (state.status === "success") redirect("/integrations?notice=disconnected");
  return state;
}

export async function syncProductsAction(): Promise<FormState> {
  const user = await requireUser();
  const blocked = await writeBlockedMessage(user.id);
  if (blocked) return { status: "error", message: blocked };
  if (!isIntegrationConfigured()) return { status: "error", message: NOT_CONFIGURED };
  const state = await guarded("sync", async () => toState(await syncProducts(user.id, "manual")));
  revalidateIntegrationViews();
  revalidatePath("/products", "layout");
  return state;
}

export async function syncOrdersAction(): Promise<FormState> {
  const user = await requireUser();
  const blocked = await writeBlockedMessage(user.id);
  if (blocked) return { status: "error", message: blocked };
  if (!isIntegrationConfigured()) return { status: "error", message: NOT_CONFIGURED };
  const state = await guarded("order sync", async () => toState(await syncOrders(user.id, "manual")));
  revalidateIntegrationViews();
  revalidatePath("/orders");
  revalidatePath("/inventory");
  revalidatePath("/products", "layout");
  return state;
}

/**
 * Applies pending order lines after a link change (same rules as a sync).
 * Failure here is not fatal: the next order sync applies them as well.
 */
async function reconcileAfterLinkChange(supabase: Awaited<ReturnType<typeof createClient>>, userId: string) {
  const { error } = await supabase.rpc("reconcile_order_stock", { p_user_id: userId });
  if (error) console.error("[integrations] reconcile after link failed", error.code);
  await checkStockAlerts(userId);
}

/**
 * Links a Coupang option to one of the user's products. Runs with the user's
 * own session: RLS and the (product_id, user_id) foreign key make linking to
 * another user's product impossible.
 */
export async function linkCoupangItemAction(itemId: string, productId: string): Promise<FormState> {
  const user = await requireUser();
  const blocked = await writeBlockedMessage(user.id);
  if (blocked) return { status: "error", message: blocked };
  if (!uuidSchema.safeParse(itemId).success || !uuidSchema.safeParse(productId).success) {
    return { status: "error", message: "대상을 찾을 수 없습니다." };
  }
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("coupang_items")
    .update({ product_id: productId }, { count: "exact" })
    .eq("id", itemId)
    .eq("user_id", user.id);
  if (error) {
    if (error.code === "23503") return { status: "error", message: "상품을 찾을 수 없습니다." };
    console.error("[integrations] link failed", error.code);
    return { status: "error", message: GENERIC_ERROR };
  }
  if (count !== 1) return { status: "error", message: "쿠팡 옵션을 찾을 수 없습니다." };
  await reconcileAfterLinkChange(supabase, user.id);

  revalidateIntegrationViews();
  revalidatePath("/orders");
  revalidatePath("/products", "layout");
  redirect(`/integrations?notice=linked`);
}

export async function unlinkCoupangItemAction(itemId: string): Promise<FormState> {
  const user = await requireUser();
  const blocked = await writeBlockedMessage(user.id);
  if (blocked) return { status: "error", message: blocked };
  if (!uuidSchema.safeParse(itemId).success) return { status: "error", message: "쿠팡 옵션을 찾을 수 없습니다." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("coupang_items")
    .update({ product_id: null })
    .eq("id", itemId)
    .eq("user_id", user.id)
    .select("id");
  if (error) {
    console.error("[integrations] unlink failed", error.code);
    return { status: "error", message: GENERIC_ERROR };
  }
  if (!data || data.length !== 1) return { status: "error", message: "쿠팡 옵션을 찾을 수 없습니다." };
  await reconcileAfterLinkChange(supabase, user.id);
  revalidatePath("/orders");

  revalidateIntegrationViews();
  revalidatePath("/products", "layout");
  redirect(`/integrations/items/${itemId}?notice=unlinked`);
}

// ---------------------------------------------------------------------
// Automatic sync settings. Writes go through the admin client (the browser
// role may only read these columns), always filtered by the user's id.
// ---------------------------------------------------------------------

async function updateAutoSync(userId: string, values: Record<string, unknown>): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from("integrations")
    .update(values)
    .eq("user_id", userId)
    .eq("provider", "coupang")
    .select("id");
  if (error) {
    console.error("[integrations] auto sync update failed", error.code);
    return false;
  }
  return (data ?? []).length === 1;
}

export async function setAutoSyncAction(enabled: boolean): Promise<FormState> {
  const user = await requireUser();
  if (enabled) {
    const blocked = await writeBlockedMessage(user.id);
    if (blocked) return { status: "error", message: blocked };
  }
  if (!isIntegrationConfigured()) return { status: "error", message: NOT_CONFIGURED };
  // Turning it on again also clears a pause and the failure count.
  const values = enabled ? { auto_sync: true, auto_sync_failures: 0, auto_sync_paused_at: null } : { auto_sync: false };
  if (!(await updateAutoSync(user.id, values))) return { status: "error", message: "먼저 쿠팡 계정을 연결해 주세요." };
  revalidateIntegrationViews();
  return { status: "success", message: enabled ? "자동 동기화를 켰습니다." : "자동 동기화를 껐습니다." };
}

export async function resumeAutoSyncAction(): Promise<FormState> {
  const user = await requireUser();
  const blocked = await writeBlockedMessage(user.id);
  if (blocked) return { status: "error", message: blocked };
  if (!isIntegrationConfigured()) return { status: "error", message: NOT_CONFIGURED };
  if (!(await updateAutoSync(user.id, { auto_sync: true, auto_sync_failures: 0, auto_sync_paused_at: null }))) {
    return { status: "error", message: "먼저 쿠팡 계정을 연결해 주세요." };
  }
  revalidateIntegrationViews();
  return { status: "success", message: "자동 동기화를 다시 시작했습니다." };
}

/**
 * Test button: runs the same automatic path the scheduler uses (failure
 * counting, retry labels, pausing), right now, for this user only.
 * Runs regardless of whether a run is "due".
 */
export async function runAutoSyncNowAction(): Promise<FormState> {
  const user = await requireUser();
  const blocked = await writeBlockedMessage(user.id);
  if (blocked) return { status: "error", message: blocked };
  if (!isIntegrationConfigured()) return { status: "error", message: NOT_CONFIGURED };
  const state = await guarded("auto sync now", async () => {
    // Stop at the first problem so one click counts as at most one failed attempt.
    const products = await runAutoSyncForUser(user.id, "products");
    if (products.result !== "success") return { status: "error", message: products.message };
    const orders = await runAutoSyncForUser(user.id, "orders");
    if (orders.result !== "success") return { status: "error", message: orders.message };
    return { status: "success", message: `자동 동기화 테스트 완료. 상품: ${products.message} 주문: ${orders.message}` };
  });
  revalidateIntegrationViews();
  revalidatePath("/orders");
  revalidatePath("/inventory");
  revalidatePath("/reorder");
  revalidatePath("/products", "layout");
  return state;
}

// ---------------------------------------------------------------------
// Test data cleanup (Mock orders and options). Runs with the user's own
// session; the database function checks the caller is this user.
// ---------------------------------------------------------------------

export async function purgeTestDataAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const blocked = await writeBlockedMessage(user.id);
  if (blocked) return { status: "error", message: blocked };
  if (String(formData.get("confirm") ?? "").trim() !== PURGE_CONFIRM_WORD) {
    return { status: "error", message: `확인을 위해 '${PURGE_CONFIRM_WORD}'를 정확히 입력해 주세요.` };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("purge_test_data", { p_user_id: user.id });
  if (error) {
    console.error("[integrations] purge test data failed", error.code);
    return { status: "error", message: GENERIC_ERROR };
  }
  const r = (data ?? {}) as { orders?: number; items?: number; products_restored?: number };
  await checkStockAlerts(user.id);
  revalidateIntegrationViews();
  revalidatePath("/orders");
  revalidatePath("/inventory");
  revalidatePath("/reorder");
  revalidatePath("/products", "layout");
  const n = (v: number | undefined) => (v ?? 0).toLocaleString("ko-KR");
  return {
    status: "success",
    message: `테스트 데이터를 삭제했습니다. 주문 ${n(r.orders)}건, 쿠팡 옵션 ${n(r.items)}개를 지우고, 상품 ${n(r.products_restored)}개의 재고를 테스트 전으로 되돌렸습니다.`,
  };
}
