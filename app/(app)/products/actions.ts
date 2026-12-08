"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { writeBlockedMessage } from "@/lib/billing/access";
import { type FormState, formToObject, toFieldErrors } from "@/lib/auth/validation";
import { getMyPlan } from "@/lib/data/account";
import { countProducts } from "@/lib/data/products";
import { isAppError, isUniqueViolation } from "@/lib/db-errors";
import { formatProductLimit, isAtProductLimit } from "@/lib/plans";
import {
  createProductSchema,
  productIdSchema,
  stockAdjustSchema,
  updateProductSchema,
} from "@/lib/products/validation";
import { checkStockAlerts } from "@/lib/notifications/service";
import { createClient } from "@/lib/supabase/server";

const GENERIC_ERROR = "저장하지 못했습니다. 잠시 후 다시 시도해 주세요.";
const SKU_TAKEN = "이미 등록된 SKU입니다. 다른 SKU를 입력해 주세요.";

function limitMessage(limit: number | null) {
  return `현재 요금제에서는 상품을 최대 ${formatProductLimit(limit)}까지 등록할 수 있습니다. 더 많은 상품을 관리하려면 요금제를 변경해 주세요.`;
}

function revalidateProductViews(productId?: string) {
  revalidatePath("/products");
  revalidatePath("/inventory");
  revalidatePath("/dashboard");
  if (productId) revalidatePath(`/products/${productId}`);
}

export async function createProductAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const blocked = await writeBlockedMessage(user.id);
  if (blocked) return { status: "error", message: blocked };
  const values = formToObject(formData);
  const parsed = createProductSchema.safeParse(values);
  if (!parsed.success) return { status: "error", fieldErrors: toFieldErrors(parsed.error), values };

  // Friendly pre-check. The database trigger enforces the same limit atomically.
  const [plan, count] = await Promise.all([getMyPlan(user.id), countProducts(user.id)]);
  if (plan && isAtProductLimit(plan.max_products, count)) {
    return { status: "error", message: limitMessage(plan.max_products), values };
  }

  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("products")
    .insert({
      user_id: user.id,
      name: d.name,
      sku: d.sku,
      option_name: d.optionName || null,
      current_stock: d.initialStock,
      safety_stock: d.safetyStock,
      lead_time_days: d.leadTimeDays,
      unit_cost: d.unitCost,
      sale_price: d.salePrice,
      status: d.status,
    })
    .select("id")
    .single();

  if (error) {
    if (isUniqueViolation(error, "products_user_id_sku_key")) {
      return { status: "error", fieldErrors: { sku: SKU_TAKEN }, values };
    }
    if (isAppError(error, "PLAN_PRODUCT_LIMIT_REACHED")) {
      return { status: "error", message: limitMessage(plan?.max_products ?? 0), values };
    }
    console.error("[products] create failed", error.code);
    return { status: "error", message: GENERIC_ERROR, values };
  }

  // Created from a Coupang option: link it. Only an option that is still
  // unlinked is updated, and RLS limits this to the user's own rows.
  let notice = "created";
  if (d.coupangItemId) {
    const { data: linked, error: linkError } = await supabase
      .from("coupang_items")
      .update({ product_id: data.id })
      .eq("id", d.coupangItemId)
      .eq("user_id", user.id)
      .is("product_id", null)
      .select("id");
    if (linkError || !linked || linked.length !== 1) {
      if (linkError) console.error("[products] coupang link failed", linkError.code);
      notice = "created_unlinked";
    } else {
      notice = "created_linked";
      // Apply this option's pending orders placed after registration (none yet, normally).
      const { error: reconcileError } = await supabase.rpc("reconcile_order_stock", { p_user_id: user.id });
      if (reconcileError) console.error("[products] reconcile failed", reconcileError.code);
      revalidatePath("/integrations");
      revalidatePath("/orders");
    }
  }

  await checkStockAlerts(user.id);
  revalidateProductViews();
  redirect(`/products/${data.id}?notice=${notice}`);
}

export async function updateProductAction(
  productId: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  const blocked = await writeBlockedMessage(user.id);
  if (blocked) return { status: "error", message: blocked };
  if (!productIdSchema.safeParse(productId).success) return { status: "error", message: "상품을 찾을 수 없습니다." };

  const values = formToObject(formData);
  const parsed = updateProductSchema.safeParse(values);
  if (!parsed.success) return { status: "error", fieldErrors: toFieldErrors(parsed.error), values };

  const d = parsed.data;
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("products")
    .update(
      {
        name: d.name,
        sku: d.sku,
        option_name: d.optionName || null,
        safety_stock: d.safetyStock,
        lead_time_days: d.leadTimeDays,
        unit_cost: d.unitCost,
        sale_price: d.salePrice,
        status: d.status,
      },
      { count: "exact" },
    )
    .eq("id", productId)
    .eq("user_id", user.id);

  if (error) {
    if (isUniqueViolation(error, "products_user_id_sku_key")) {
      return { status: "error", fieldErrors: { sku: SKU_TAKEN }, values };
    }
    console.error("[products] update failed", error.code);
    return { status: "error", message: GENERIC_ERROR, values };
  }
  if (count !== 1) return { status: "error", message: "상품을 찾을 수 없습니다.", values };

  await checkStockAlerts(user.id); // safety stock / lead time can change the level
  revalidateProductViews(productId);
  redirect(`/products/${productId}?notice=updated`);
}

export async function deleteProductAction(productId: string): Promise<FormState> {
  const user = await requireUser();
  const blocked = await writeBlockedMessage(user.id);
  if (blocked) return { status: "error", message: blocked };
  if (!productIdSchema.safeParse(productId).success) return { status: "error", message: "상품을 찾을 수 없습니다." };

  const supabase = await createClient();
  const { error, count } = await supabase
    .from("products")
    .delete({ count: "exact" })
    .eq("id", productId)
    .eq("user_id", user.id);

  if (error) {
    console.error("[products] delete failed", error.code);
    return { status: "error", message: "삭제하지 못했습니다. 잠시 후 다시 시도해 주세요." };
  }
  if (count !== 1) return { status: "error", message: "상품을 찾을 수 없습니다." };

  revalidateProductViews();
  redirect("/products?notice=deleted");
}

export async function adjustStockAction(
  productId: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  const blocked = await writeBlockedMessage(user.id);
  if (blocked) return { status: "error", message: blocked };
  if (!productIdSchema.safeParse(productId).success) return { status: "error", message: "상품을 찾을 수 없습니다." };

  const values = formToObject(formData);
  const parsed = stockAdjustSchema.safeParse(values);
  if (!parsed.success) return { status: "error", fieldErrors: toFieldErrors(parsed.error), values };

  const { mode, quantity, note, eventKey } = parsed.data;
  const supabase = await createClient();
  // The form's one-time key makes a double click or retry a no-op.
  const key = `manual:${eventKey}`;

  const { error } =
    mode === "delta"
      ? await supabase.rpc("apply_stock_movement", {
          p_user_id: user.id,
          p_product_id: productId,
          p_delta: quantity,
          p_reason: "manual_adjust",
          p_event_key: key,
          p_note: note || null,
        })
      : await supabase.rpc("set_stock_level", {
          p_product_id: productId,
          p_target: quantity,
          p_event_key: key,
          p_note: note || null,
        });

  if (error) {
    if (isAppError(error, "PRODUCT_NOT_FOUND")) return { status: "error", message: "상품을 찾을 수 없습니다." };
    console.error("[products] stock adjust failed", error.code);
    return { status: "error", message: "재고를 조정하지 못했습니다. 잠시 후 다시 시도해 주세요.", values };
  }

  await checkStockAlerts(user.id);
  revalidateProductViews(productId);
  return { status: "success", message: "재고를 조정했습니다." };
}
