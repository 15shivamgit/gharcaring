import { cronGuard } from "@/lib/cron/auth";
import { runCronJob } from "@/lib/cron/run";
import { getDatabaseUrl } from "@/lib/db/env";
import { runDispatchSweep } from "@/lib/services/dispatch";

/**
 * Hostinger cron, every minute or the shortest interval allowed (03-data-model §7, P4-T07):
 * expires overdue dispatch offers and makes the next ones; retries bookings nobody was found for.
 * `x-cron-secret` required. Answers `{ advanced }`; safe to run twice.
 */
export async function GET(request: Request) {
  const denied = cronGuard(request);
  if (denied) return denied;
  if (!getDatabaseUrl()) return json({ error: "NO_DATABASE" }, 503);
  return json(await runCronJob("dispatch", () => runDispatchSweep()), 200);
}

export const POST = GET;

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
