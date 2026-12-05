"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { type FormState, formToObject, profileSchema, toFieldErrors } from "@/lib/auth/validation";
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
