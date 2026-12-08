"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/auth/validation";
import {
  BillingError,
  type BillingOutcome,
  billingTestToolsEnabled,
  cancelSubscription,
  changePlan,
  giveConsent,
  hoursToNextBillingEvent,
  resumeSubscription,
  runBillingForUser,
  type BillingRunResult,
  shiftBillingClock,
} from "@/lib/billing/service";
import { isIntegrationConfigured, isPaymentConfigured } from "@/lib/env.server";

const NOT_CONFIGURED = "결제 설정이 완료되지 않았습니다. 설정 안내(.env.local)를 확인해 주세요.";
const GENERIC_ERROR = "처리하지 못했습니다. 잠시 후 다시 시도해 주세요.";

async function run(label: string, fn: (userId: string) => Promise<string | BillingOutcome>): Promise<FormState> {
  const user = await requireUser("/billing");
  if (!isIntegrationConfigured() || !isPaymentConfigured()) return { status: "error", message: NOT_CONFIGURED };
  let notice: string | null = null;
  try {
    const out = await fn(user.id);
    if (typeof out === "string") return { status: "success", message: out };
    if (!out.notice) return { status: "success", message: out.message };
    notice = out.notice;
  } catch (err) {
    if (err instanceof BillingError) return { status: "error", message: err.userMessage };
    console.error(`[billing] ${label} failed`, err instanceof Error ? err.message.slice(0, 60) : "unknown");
    return { status: "error", message: GENERIC_ERROR };
  } finally {
    // Banners in the app layout depend on the subscription.
    revalidatePath("/", "layout");
  }
  // The button that was pressed may no longer exist after the change, so the
  // confirmation is shown by the page itself.
  redirect(`/billing?notice=${notice}`);
}

export async function consentAction(): Promise<FormState> {
  return run("consent", giveConsent);
}

export async function cancelAction(): Promise<FormState> {
  return run("cancel", cancelSubscription);
}

export async function resumeAction(): Promise<FormState> {
  return run("resume", resumeSubscription);
}

export async function changePlanAction(planId: string): Promise<FormState> {
  if (planId !== "basic" && planId !== "pro") return { status: "error", message: "선택할 수 없는 요금제입니다." };
  return run("change plan", (userId) => changePlan(userId, planId));
}

// ---------------------------------------------------------------------
// Test tools (test payment modes only)
// ---------------------------------------------------------------------

function describe(r: BillingRunResult): string {
  switch (r.action) {
    case "none":
      return "지금 처리할 일이 없습니다.";
    case "send_trial_notice":
      return r.outcome === "sent" ? "체험 종료 안내 메일을 보냈습니다(설정 > 보낸 메일함에서 확인)." : "안내 메일은 이미 보냈습니다.";
    case "charge":
      return (
        {
          paid: "결제에 성공했습니다(테스트).",
          failed: "결제에 실패했습니다(테스트). 하루 뒤 다시 시도합니다.",
          unknown: "결제 결과를 아직 알 수 없습니다. 잠시 후 다시 확인합니다.",
          busy: "이미 처리 중인 결제가 있습니다.",
        } as Record<string, string>
      )[r.outcome ?? ""] ?? "결제를 처리했습니다.";
    case "expire":
      if (r.outcome === "no_consent") return "동의가 없어 결제하지 않고 이용을 중지했습니다(보기만 가능).";
      if (r.outcome === "no_card") return "등록된 카드가 없어 결제하지 않고 이용을 중지했습니다(보기만 가능).";
      return "결제가 되지 않아 이용을 중지했습니다(보기만 가능).";
    case "end_canceled":
      return "해지가 완료되었습니다(보기만 가능).";
    default:
      return "처리했습니다.";
  }
}

function assertTestTools() {
  if (!billingTestToolsEnabled()) throw new BillingError("테스트 모드에서만 쓸 수 있습니다.");
}

/** Runs the daily billing job for this user only, right now. */
export async function runBillingNowAction(): Promise<FormState> {
  return run("run now", async (userId) => {
    assertTestTools();
    return describe(await runBillingForUser(userId));
  });
}

/** Moves this user's billing dates one day into the past, then runs the job. */
export async function passOneDayAction(): Promise<FormState> {
  return run("pass day", async (userId) => {
    assertTestTools();
    await shiftBillingClock(userId, 24);
    return `하루가 지난 것으로 처리했습니다. ${describe(await runBillingForUser(userId))}`;
  });
}

/** Jumps to the next billing event (notice day, trial end, billing date, retry), then runs the job. */
export async function skipToNextEventAction(): Promise<FormState> {
  return run("skip", async (userId) => {
    assertTestTools();
    const hours = await hoursToNextBillingEvent(userId);
    if (hours === null) return "다음 결제 일정이 없습니다.";
    await shiftBillingClock(userId, hours + 0.01);
    return `다음 일정으로 건너뛰었습니다. ${describe(await runBillingForUser(userId))}`;
  });
}
