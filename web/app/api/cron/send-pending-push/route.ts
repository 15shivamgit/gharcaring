import { cronGuard } from "@/lib/cron/auth";
import { runCronJob } from "@/lib/cron/run";
import { getDatabaseUrl } from "@/lib/db/env";
import { retryPendingPushes } from "@/lib/services/notify";
import { retryPendingSms } from "@/lib/services/sms";

/**
 * Hostinger cron, every 5 minutes (03-data-model §7, P6-T03): notification pushes that never went
 * (still `pending` after a minute) or failed (tried 2+ min ago) are sent again — fewer than 5
 * tries, at most 12 h old, 200 per run. A push service answering 404/410 deletes that
 * subscription. Status SMS (P6-T10) too: `pending` after a minute or `failed` 2+ min ago, fewer
 * than 3 tries, at most 12 h old. `x-cron-secret` required. Answers
 * `{ sent, failed, skipped, sms: { sent, failed, skipped } }`; safe to run twice.
 */
export async function GET(request: Request) {
  const denied = cronGuard(request);
  if (denied) return denied;
  if (!getDatabaseUrl()) return json({ error: "NO_DATABASE" }, 503);
  return json(await runCronJob("send-pending-push", async () => ({ ...(await retryPendingPushes()), sms: await retryPendingSms() })), 200);
}

export const POST = GET;

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
