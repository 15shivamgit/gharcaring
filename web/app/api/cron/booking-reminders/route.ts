import { cronGuard } from "@/lib/cron/auth";
import { runCronJob } from "@/lib/cron/run";
import { getDatabaseUrl } from "@/lib/db/env";
import { sendBookingReminders } from "@/lib/services/reminders";

/**
 * Hostinger cron, every 5 minutes (03-data-model §7, P6-T05): an hour before a slot starts, the
 * customer and the technician of each assigned booking are reminded; 30 minutes into it, a
 * technician who hasn't started the journey is reported to every admin. Each goes once per
 * booking and slot. `x-cron-secret` required. Answers `{ reminded, alerted }`; safe to run twice.
 */
export async function GET(request: Request) {
  const denied = cronGuard(request);
  if (denied) return denied;
  if (!getDatabaseUrl()) return json({ error: "NO_DATABASE" }, 503);
  return json(await runCronJob("booking-reminders", () => sendBookingReminders()), 200);
}

export const POST = GET;

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
