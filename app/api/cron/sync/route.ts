import { getCronSecret, isIntegrationConfigured } from "@/lib/env.server";
import type { AutoSyncJob } from "@/lib/integrations/auto-sync-policy";
import { runScheduledSync } from "@/lib/integrations/auto-sync";
import { bearerMatches } from "@/lib/security/bearer";

/*
 * Scheduled sync endpoint: /api/cron/sync?job=orders  or  ?job=products
 * Requires "Authorization: Bearer <CRON_SECRET>". Which scheduler calls it
 * (and how often) is set up in PHASE 8 after checking that service's docs.
 * The response holds counts only, never user data.
 */

const NO_STORE = { "Cache-Control": "no-store" };

async function handle(request: Request) {
  const secret = getCronSecret();
  if (!secret) return Response.json({ error: "cron_not_configured" }, { status: 503, headers: NO_STORE });
  if (!bearerMatches(request.headers.get("authorization"), secret)) {
    return Response.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
  }
  if (!isIntegrationConfigured()) return Response.json({ error: "integration_not_configured" }, { status: 503, headers: NO_STORE });

  const jobParam = new URL(request.url).searchParams.get("job");
  if (jobParam !== "orders" && jobParam !== "products") {
    return Response.json({ error: "invalid_job" }, { status: 400, headers: NO_STORE });
  }
  try {
    const summary = await runScheduledSync(jobParam as AutoSyncJob);
    return Response.json(summary, { headers: NO_STORE });
  } catch (err) {
    console.error("[cron] sync failed", err instanceof Error ? err.message.slice(0, 80) : "unknown");
    return Response.json({ error: "failed" }, { status: 500, headers: NO_STORE });
  }
}

export const GET = handle;
export const POST = handle;
