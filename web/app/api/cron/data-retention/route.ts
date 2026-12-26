import { cronGuard } from "@/lib/cron/auth";
import { runCronJob } from "@/lib/cron/run";
import { getDatabaseUrl } from "@/lib/db/env";
import { deleteOldData } from "@/lib/services/retention";

/**
 * Hostinger cron, daily at 21:00 UTC = 2:30 IST (03-data-model §7, P8-T19, guides/05 §6): old booking
 * photos, visit statistics, distances from the pin, staff actions, expired sign-ins and request counters
 * are deleted, as the privacy policy says. `x-cron-secret` required. Answers how many of each; safe to
 * run twice.
 */
export async function GET(request: Request) {
  const denied = cronGuard(request);
  if (denied) return denied;
  if (!getDatabaseUrl()) return json({ error: "NO_DATABASE" }, 503);
  return json(await runCronJob("data-retention", () => deleteOldData()), 200);
}

export const POST = GET;

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
