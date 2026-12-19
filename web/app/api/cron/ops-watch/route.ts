import { cronGuard } from "@/lib/cron/auth";
import { runCronJob } from "@/lib/cron/run";
import { getDatabaseUrl } from "@/lib/db/env";
import { watchOps } from "@/lib/services/ops-watch";

/**
 * Hostinger cron, every 15 minutes (P8-T08): when Integrations health has red lines, staff with
 * `settings.edit` get an `ops_alert` push (the same list again after 6 hours at most).
 * `x-cron-secret` required. Answers `{ red, notified }`.
 */
export async function GET(request: Request) {
  const denied = cronGuard(request);
  if (denied) return denied;
  if (!getDatabaseUrl()) return json({ error: "NO_DATABASE" }, 503);
  return json(await runCronJob("ops-watch", () => watchOps()), 200);
}

export const POST = GET;

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
