import { cronGuard } from "@/lib/cron/auth";
import { runCronJob } from "@/lib/cron/run";
import { getDatabaseUrl } from "@/lib/db/env";
import { alertUnassignedBookings } from "@/lib/services/alerts";

/**
 * Hostinger cron, every 5 minutes (03-data-model §7, P4-T10): bookings waiting for staff —
 * pending for more than 10 minutes, or dispatch gave up — get one staff-only `unassigned_alert`
 * event and a notification to every admin (P6-T03). `x-cron-secret` required. Answers
 * `{ alerted }`; safe to run twice.
 */
export async function GET(request: Request) {
  const denied = cronGuard(request);
  if (denied) return denied;
  if (!getDatabaseUrl()) return json({ error: "NO_DATABASE" }, 503);
  return json(await runCronJob("unassigned-alert", () => alertUnassignedBookings()), 200);
}

export const POST = GET;

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
