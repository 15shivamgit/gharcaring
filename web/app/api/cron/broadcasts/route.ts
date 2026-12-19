import { cronGuard } from "@/lib/cron/auth";
import { runCronJob } from "@/lib/cron/run";
import { getDatabaseUrl } from "@/lib/db/env";
import { runDueBroadcasts } from "@/lib/services/broadcasts";

/**
 * Hostinger cron, every minute or the shortest interval allowed (AC-T08, 09 §6.6): sends the
 * broadcasts whose time has come. `x-cron-secret` required. Answers `{ sent, recipients }`; safe
 * to run twice (each broadcast is locked while it is sent).
 */
export async function GET(request: Request) {
  const denied = cronGuard(request);
  if (denied) return denied;
  if (!getDatabaseUrl()) return json({ error: "NO_DATABASE" }, 503);
  return json(await runCronJob("broadcasts", () => runDueBroadcasts()), 200);
}

export const POST = GET;

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
