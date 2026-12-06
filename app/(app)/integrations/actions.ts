"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { type FormState, toFieldErrors } from "@/lib/auth/validation";
import { isIntegrationConfigured } from "@/lib/env.server";
import { disconnect, retestConnection, saveAndTestConnection, syncOrders, syncProducts } from "@/lib/integrations/service";
import { connectionSchema, uuidSchema } from "@/lib/integrations/validation";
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
  // Read only the expected fields. Keys are never echoed back in `values`.
  const raw = {
    vendorId: String(formData.get("vendorId") ?? ""),
    accessKey: String(formData.get("accessKey") ?? ""),
    secretKey: String(formData.get("secretKey") ?? ""),
  };
  const values = { vendorId: raw.vendorId };
  if (!isIntegrationConfigured()) return { status: "error", message: NOT_CONFIGURED, values };

  const parsed = connectionSchema.safeParse(raw);
  if (!parsed.success) return { status: "error", fieldErrors: toFieldErrors(parsed.error), values };

  const state = await guarded("connect", async () => toState(await saveAndTestConnection(user.id, parsed.data)));
  revalidateIntegrationViews();
  return { ...state, values };
}

export async function testConnectionAction(): Promise<FormState> {
  const user = await requireUser();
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
  if (!isIntegrationConfigured()) return { status: "error", message: NOT_CONFIGURED };
  const state = await guarded("sync", async () => toState(await syncProducts(user.id, "manual")));
  revalidateIntegrationViews();
  revalidatePath("/products", "layout");
  return state;
}

export async function syncOrdersAction(): Promise<FormState> {
  const user = await requireUser();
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
}

/**
 * Links a Coupang option to one of the user's products. Runs with the user's
 * own session: RLS and the (product_id, user_id) foreign key make linking to
 * another user's product impossible.
 */
export async function linkCoupangItemAction(itemId: string, productId: string): Promise<FormState> {
  const user = await requireUser();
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
