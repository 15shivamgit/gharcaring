import { cronGuard } from "@/lib/cron/auth";
import { runCronJob } from "@/lib/cron/run";
import { getDatabaseUrl } from "@/lib/db/env";
import { restartFutureDispatch } from "@/lib/services/dispatch";

/**
 * Hostinger cron, daily at 02:30 UTC = 8:00 IST (03-data-model §7, 06 §4 "Daily restart",
 * P4-T10): pending bookings for today or later that dispatch gave up on start a new cycle.
 * `x-cron-secret` required. Answers `{ restarted }`; safe to run twice.
 */
export async function GET(request: Request) {
  const denied = cronGuard(request);
  if (denied) return denied;
  if (!getDatabaseUrl()) return json({ error: "NO_DATABASE" }, 503);
  return json(await runCronJob("dispatch-future", () => restartFutureDispatch()), 200);
}

export const POST = GET;

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
