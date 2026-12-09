"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { type FormState, formToObject, profileSchema, toFieldErrors } from "@/lib/auth/validation";
import { sendTestEmail } from "@/lib/notifications/service";
import { notificationSettingsSchema } from "@/lib/notifications/validation";
import { createClient } from "@/lib/supabase/server";

export async function updateProfileAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const raw = formToObject(formData);
  const parsed = profileSchema.safeParse(raw);
  if (!parsed.success) return { status: "error", fieldErrors: toFieldErrors(parsed.error), values: raw };

  const supabase = await createClient();
  // RLS + explicit user_id filter: only the caller's own row can change.
  const { error, count } = await supabase
    .from("profiles")
    .update(
      { business_name: parsed.data.businessName || null, contact_name: parsed.data.contactName || null },
      { count: "exact" },
    )
    .eq("user_id", user.id);

  if (error || count !== 1) {
    return { status: "error", message: "저장하지 못했습니다. 잠시 후 다시 시도해 주세요.", values: raw };
  }
  revalidatePath("/", "layout");
  return { status: "success", message: "프로필을 저장했습니다.", values: raw };
}

export async function saveNotificationSettingsAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const raw = formToObject(formData);
  const parsed = notificationSettingsSchema.safeParse(raw);
  if (!parsed.success) return { status: "error", fieldErrors: toFieldErrors(parsed.error), values: raw };
  const d = parsed.data;

  const supabase = await createClient();
  const values = {
    email_enabled: d.emailEnabled,
    notify_stockout: d.notifyStockout,
    notify_reorder: d.notifyReorder,
    notify_spike: d.notifySpike,
    recipient_email: d.recipientEmail || null,
  };
  // RLS: a user can only update / insert their own row. Update first; the
  // row is created on the first save.
  const updated = await supabase.from("notification_settings").update(values, { count: "exact" }).eq("user_id", user.id);
  let error = updated.error;
  if (!error && updated.count === 0) {
    ({ error } = await supabase.from("notification_settings").insert({ user_id: user.id, ...values }));
  }
  if (error) {
    console.error("[settings] notification settings save failed", error.code);
    return { status: "error", message: "저장하지 못했습니다. 잠시 후 다시 시도해 주세요.", values: raw };
  }
  revalidatePath("/settings");
  return { status: "success", message: "알림 설정을 저장했습니다.", values: raw };
}

export async function sendTestEmailAction(): Promise<FormState> {
  const user = await requireUser();
  const result = await sendTestEmail(user.id);
  revalidatePath("/settings");
  return { status: result.ok ? "success" : "error", message: result.message };
}
