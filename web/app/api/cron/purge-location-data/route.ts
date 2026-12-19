import { cronGuard } from "@/lib/cron/auth";
import { runCronJob } from "@/lib/cron/run";
import { getDatabaseUrl } from "@/lib/db/env";
import { purgeLiveLocations } from "@/lib/services/tracking";

/**
 * Hostinger cron, daily (03-data-model §7, P5-T01): deletes live journey points of bookings that
 * are no longer on the way / arrived — a safety net, since the services delete them already.
 * `x-cron-secret` required. Answers `{ purged }`; safe to run twice.
 */
export async function GET(request: Request) {
  const denied = cronGuard(request);
  if (denied) return denied;
  if (!getDatabaseUrl()) return json({ error: "NO_DATABASE" }, 503);
  return json(await runCronJob("purge-location-data", () => purgeLiveLocations()), 200);
}

export const POST = GET;

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
