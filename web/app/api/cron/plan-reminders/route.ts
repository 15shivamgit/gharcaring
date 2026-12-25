import { cronGuard } from "@/lib/cron/auth";
import { runCronJob } from "@/lib/cron/run";
import { getDatabaseUrl } from "@/lib/db/env";
import { runPlanReminders } from "@/lib/services/plan-reminders";

/**
 * Hostinger cron, daily at 04:30 UTC = 10:00 IST (03-data-model §7, P9-T10, 06 §18.4): care plans
 * past their last day expire, "ends soon" goes 15 days before, and the latest due visit is reminded
 * once. `x-cron-secret` required. Answers `{ expired, ending, due }`; safe to run twice.
 */
export async function GET(request: Request) {
  const denied = cronGuard(request);
  if (denied) return denied;
  if (!getDatabaseUrl()) return json({ error: "NO_DATABASE" }, 503);
  return json(await runCronJob("plan-reminders", () => runPlanReminders()), 200);
}

export const POST = GET;

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
