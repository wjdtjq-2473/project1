import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { completeCardRegistration } from "@/lib/billing/service";
import { getPaymentMode } from "@/lib/env.server";

/*
 * Toss successUrl. Toss adds ?customerKey=&authKey= (official SDK docs).
 * The customerKey must be the signed-in user's own key (checked in the
 * service); then the billing key is issued and stored encrypted.
 * Nothing is charged here.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const go = (path: string) => NextResponse.redirect(new URL(path, request.url), { headers: { "Cache-Control": "no-store" } });
  const back = (code: string) => go(`/setup/card?code=${code}`);

  const user = await getCurrentUser();
  if (!user) return go("/login?next=/setup/card");
  if (getPaymentMode() !== "toss_test") return back("NOT_AVAILABLE");

  const authKey = url.searchParams.get("authKey") ?? "";
  const customerKey = url.searchParams.get("customerKey") ?? "";
  if (!authKey || !customerKey) return back("MISSING_PARAMS");

  try {
    const { firstTrial } = await completeCardRegistration(user.id, authKey, customerKey);
    return go(firstTrial ? "/dashboard?notice=trial_started" : "/billing?notice=card_changed");
  } catch (err) {
    // Never log authKey / customerKey.
    console.error("[billing] card registration failed", err instanceof Error ? err.name : "unknown");
    return back("REGISTER_FAILED");
  }
}
