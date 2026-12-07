"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { BillingError, completeCardRegistration, startCardRegistration } from "@/lib/billing/service";
import { mockAuthKey } from "@/lib/billing/provider";
import { getPaymentMode, isIntegrationConfigured } from "@/lib/env.server";

/** Mock mode only: "register" one of the test cards (nothing is sent anywhere). */
export async function registerMockCardAction(formData: FormData) {
  const user = await requireUser("/setup/card");
  const back = (code: string) => redirect(`/setup/card?code=${code}`);
  if (getPaymentMode() !== "mock" || !isIntegrationConfigured()) back("NOT_AVAILABLE");
  const card = formData.get("card") === "fail" ? "fail" : "ok";

  let firstTrial = false;
  try {
    const { customerKey } = await startCardRegistration(user.id);
    ({ firstTrial } = await completeCardRegistration(user.id, mockAuthKey(card), customerKey));
  } catch (err) {
    console.error("[billing] mock card registration failed", err instanceof BillingError ? "billing_error" : err instanceof Error ? err.message.slice(0, 60) : "unknown");
    back("REGISTER_FAILED");
  }
  revalidatePath("/", "layout");
  redirect(firstTrial ? "/dashboard?notice=trial_started" : "/billing?notice=card_changed");
}
