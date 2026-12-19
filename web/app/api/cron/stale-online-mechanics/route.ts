import { cronGuard } from "@/lib/cron/auth";
import { runCronJob } from "@/lib/cron/run";
import { getDatabaseUrl } from "@/lib/db/env";
import { setStaleMechanicsOffline } from "@/lib/services/locations";

/**
 * Hostinger cron, every 5 min (03-data-model §7, P4-T06): online mechanics whose app has sent no
 * location for 20 min → offline, with a "You were set offline" notification (P6-T03); last-known
 * rows of mechanics offline for 24 h → deleted.
 * `x-cron-secret` required. Answers `{ setOffline, cleared }`; safe to run twice.
 */
export async function GET(request: Request) {
  const denied = cronGuard(request);
  if (denied) return denied;
  if (!getDatabaseUrl()) return json({ error: "NO_DATABASE" }, 503);
  return json(await runCronJob("stale-online-mechanics", () => setStaleMechanicsOffline()), 200);
}

export const POST = GET;

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
