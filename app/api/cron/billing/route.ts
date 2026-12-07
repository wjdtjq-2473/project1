import { runBillingJob } from "@/lib/billing/service";
import { getCronSecret, isIntegrationConfigured, isPaymentConfigured } from "@/lib/env.server";
import { bearerMatches } from "@/lib/security/bearer";

/*
 * Daily billing job: /api/cron/billing
 * Requires "Authorization: Bearer <CRON_SECRET>". Sends trial-end notices,
 * charges due subscriptions (test modes only), retries failed payments and
 * ends expired / canceled ones. The response holds counts only.
 */

const NO_STORE = { "Cache-Control": "no-store" };
// A Toss billing approval can take up to 60 s per charge.
export const maxDuration = 300;

async function handle(request: Request) {
  const secret = getCronSecret();
  if (!secret) return Response.json({ error: "cron_not_configured" }, { status: 503, headers: NO_STORE });
  if (!bearerMatches(request.headers.get("authorization"), secret)) {
    return Response.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
  }
  if (!isIntegrationConfigured() || !isPaymentConfigured()) {
    return Response.json({ error: "billing_not_configured" }, { status: 503, headers: NO_STORE });
  }
  try {
    const summary = await runBillingJob();
    return Response.json(summary, { headers: NO_STORE });
  } catch (err) {
    console.error("[cron] billing failed", err instanceof Error ? err.message.slice(0, 80) : "unknown");
    return Response.json({ error: "failed" }, { status: 500, headers: NO_STORE });
  }
}

export const GET = handle;
export const POST = handle;
