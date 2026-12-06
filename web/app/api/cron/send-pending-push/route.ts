import { cronGuard } from "@/lib/cron/auth";
import { getDatabaseUrl } from "@/lib/db/env";
import { retryPendingPushes } from "@/lib/services/notify";

/**
 * Hostinger cron, every 5 minutes (03-data-model §7, P6-T03): notification pushes that never went
 * (still `pending` after a minute) or failed (tried 2+ min ago) are sent again — fewer than 5
 * tries, at most 12 h old, 200 per run. A push service answering 404/410 deletes that
 * subscription. `x-cron-secret` required. Answers `{ sent, failed, skipped }`; safe to run twice.
 */
export async function GET(request: Request) {
  const denied = cronGuard(request);
  if (denied) return denied;
  if (!getDatabaseUrl()) return json({ error: "NO_DATABASE" }, 503);
  return json(await retryPendingPushes(), 200);
}

export const POST = GET;

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
