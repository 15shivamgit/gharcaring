import { cronGuard } from "@/lib/cron/auth";
import { runCronJob } from "@/lib/cron/run";
import { getDatabaseUrl } from "@/lib/db/env";
import { rollupFunnel } from "@/lib/services/reports";

/**
 * Hostinger cron, every 15 minutes (P8-T14, 09 §6.7): rebuilds the funnel summary for today and
 * yesterday (IST) and up to 30 older days not built yet. `x-cron-secret` required. Answers `{ days, rows }`.
 */
export async function GET(request: Request) {
  const denied = cronGuard(request);
  if (denied) return denied;
  if (!getDatabaseUrl()) return json({ error: "NO_DATABASE" }, 503);
  return json(await runCronJob("report-rollup", () => rollupFunnel()), 200);
}

export const POST = GET;

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
