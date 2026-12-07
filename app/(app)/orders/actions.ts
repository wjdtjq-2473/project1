"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { writeBlockedMessage } from "@/lib/billing/access";
import type { FormState } from "@/lib/auth/validation";
import { isAppError } from "@/lib/db-errors";
import { uuidSchema } from "@/lib/integrations/validation";
import { checkStockAlerts } from "@/lib/notifications/service";
import { createClient } from "@/lib/supabase/server";

/** The seller confirms a returned item is back in stock (sellable). */
export async function confirmReturnRestockAction(orderItemId: string): Promise<FormState> {
  const user = await requireUser();
  const blocked = await writeBlockedMessage(user.id);
  if (blocked) return { status: "error", message: blocked };
  if (!uuidSchema.safeParse(orderItemId).success) return { status: "error", message: "주문을 찾을 수 없습니다." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("confirm_return_restock", { p_order_item_id: orderItemId });
  if (error) {
    if (isAppError(error, "ORDER_ITEM_NOT_FOUND")) return { status: "error", message: "주문을 찾을 수 없습니다." };
    if (isAppError(error, "NOT_RETURNED")) return { status: "error", message: "반품 완료된 주문만 재입고할 수 있습니다." };
    if (isAppError(error, "NO_LINKED_PRODUCT")) {
      return { status: "error", message: "연결된 내 상품이 없습니다. 쿠팡 연동에서 옵션을 먼저 연결해 주세요." };
    }
    console.error("[orders] return restock failed", error.code);
    return { status: "error", message: "재입고하지 못했습니다. 잠시 후 다시 시도해 주세요." };
  }

  await checkStockAlerts(user.id); // stock went up: lowers the stored alert level
  revalidatePath("/orders");
  revalidatePath("/inventory");
  revalidatePath("/dashboard");
  revalidatePath("/products", "layout");
  return {
    status: "success",
    message: data === null ? "이미 재입고 처리된 주문입니다." : `재입고했습니다. 현재 재고 ${Number(data).toLocaleString("ko-KR")}개`,
  };
}
