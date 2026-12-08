"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { type FormState, formToObject } from "@/lib/auth/validation";
import { writeBlockedMessage } from "@/lib/billing/access";
import { getMyPlan } from "@/lib/data/account";
import { countProducts } from "@/lib/data/products";
import { isAppError, isUniqueViolation } from "@/lib/db-errors";
import { getCoupangMode } from "@/lib/env.server";
import { checkStockAlerts } from "@/lib/notifications/service";
import { formatProductLimit } from "@/lib/plans";
import { parseBulkForm, skuForVendorItem } from "@/lib/products/bulk";
import { createClient } from "@/lib/supabase/server";

const GENERIC_ERROR = "저장하지 못했습니다. 잠시 후 다시 시도해 주세요.";

/**
 * Creates one product per picked Coupang option and links it to exactly that
 * option (by its row id, i.e. its vendor_item_id). Runs with the user's own
 * session, so RLS, the column grants, the plan-limit trigger and the
 * read-only trigger all apply. Only options that are still unlinked are used.
 * Orders placed before the product existed are not taken off its stock
 * (reconcile_order_stock only applies orders after tracking_started_at);
 * they still count as sales history for the forecast.
 */
export async function bulkCreateFromCoupangAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser("/integrations/bulk");
  const blocked = await writeBlockedMessage(user.id);
  if (blocked) return { status: "error", message: blocked };

  const values = formToObject(formData);
  const picked = formData.getAll("pick").filter((v): v is string => typeof v === "string");
  values.pick = picked.join(",");
  const parsed = parseBulkForm(values, picked);
  if (!parsed.ok) return { status: "error", message: parsed.message, fieldErrors: parsed.fieldErrors, values };

  const supabase = await createClient();
  const { data: items, error: itemsError } = await supabase
    .from("coupang_items")
    .select("id, vendor_item_id, item_name, option_name, product_id")
    .eq("user_id", user.id)
    .eq("data_source", getCoupangMode())
    .in(
      "id",
      parsed.rows.map((r) => r.itemId),
    );
  if (itemsError) {
    console.error("[bulk] items load failed", itemsError.code);
    return { status: "error", message: GENERIC_ERROR, values };
  }
  const byId = new Map((items ?? []).map((i) => [i.id as string, i]));
  const todo = parsed.rows.filter((r) => byId.get(r.itemId) && !byId.get(r.itemId)!.product_id);
  if (todo.length === 0) return { status: "error", message: "고른 쿠팡 옵션이 이미 연결되었거나 찾을 수 없습니다. 화면을 새로고침해 주세요.", values };

  // Friendly pre-check; the database trigger enforces the limit as well.
  const [plan, count] = await Promise.all([getMyPlan(user.id), countProducts(user.id)]);
  if (plan?.max_products != null && count + todo.length > plan.max_products) {
    const room = Math.max(0, plan.max_products - count);
    return {
      status: "error",
      message: `현재 요금제는 상품을 최대 ${formatProductLimit(plan.max_products)}까지 등록할 수 있어 ${room}개만 더 만들 수 있습니다. 고른 개수를 줄이거나 요금제를 바꿔 주세요.`,
      values,
    };
  }

  let made = 0;
  let skipped = parsed.rows.length - todo.length;
  for (const r of todo) {
    const item = byId.get(r.itemId)!;
    const { data: product, error } = await supabase
      .from("products")
      .insert({
        user_id: user.id,
        name: String(item.item_name ?? "").slice(0, 200) || skuForVendorItem(String(item.vendor_item_id)),
        sku: skuForVendorItem(String(item.vendor_item_id)),
        option_name: item.option_name ? String(item.option_name).slice(0, 200) : null,
        current_stock: r.stock,
        safety_stock: parsed.safetyStock,
        lead_time_days: parsed.leadTimeDays,
        unit_cost: r.unitCost,
        sale_price: r.salePrice,
        status: "active",
      })
      .select("id")
      .single();
    if (error || !product) {
      if (error && isAppError(error, "PLAN_PRODUCT_LIMIT_REACHED")) break;
      if (!(error && isUniqueViolation(error, "products_user_id_sku_key"))) console.error("[bulk] create failed", error?.code);
      skipped++;
      continue;
    }
    const { data: linked, error: linkError } = await supabase
      .from("coupang_items")
      .update({ product_id: product.id })
      .eq("id", r.itemId)
      .eq("user_id", user.id)
      .is("product_id", null)
      .select("id");
    if (linkError || !linked || linked.length !== 1) {
      // Someone linked it meanwhile: remove the product we just made.
      if (linkError) console.error("[bulk] link failed", linkError.code);
      await supabase.from("products").delete().eq("id", product.id).eq("user_id", user.id);
      skipped++;
      continue;
    }
    made++;
  }

  if (made > 0) {
    const { error } = await supabase.rpc("reconcile_order_stock", { p_user_id: user.id });
    if (error) console.error("[bulk] reconcile failed", error.code);
    await checkStockAlerts(user.id);
  }
  revalidatePath("/products", "layout");
  revalidatePath("/integrations");
  revalidatePath("/inventory");
  revalidatePath("/reorder");
  revalidatePath("/orders");
  revalidatePath("/dashboard");
  if (made === 0) return { status: "error", message: "상품을 만들지 못했습니다. 같은 SKU의 상품이 이미 있는지 확인해 주세요.", values };
  redirect(`/dashboard?notice=bulk_created&made=${made}&skipped=${skipped}`);
}
