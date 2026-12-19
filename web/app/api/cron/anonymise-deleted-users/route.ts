import { cronGuard } from "@/lib/cron/auth";
import { runCronJob } from "@/lib/cron/run";
import { getDatabaseUrl } from "@/lib/db/env";
import { anonymiseDeletedUsers } from "@/lib/services/account-deletion";

/**
 * Hostinger cron, daily (03-data-model §7, P8-T02, guides/05 §5.1): accounts deleted more than
 * 30 days ago are erased — name, phone, photo, addresses, partner bank details and documents —
 * while bookings, payments and invoices stay without a name. `x-cron-secret` required. Answers
 * `{ anonymised }`; safe to run twice.
 */
export async function GET(request: Request) {
  const denied = cronGuard(request);
  if (denied) return denied;
  if (!getDatabaseUrl()) return json({ error: "NO_DATABASE" }, 503);
  return json(await runCronJob("anonymise-deleted-users", () => anonymiseDeletedUsers()), 200);
}

export const POST = GET;

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
