import { cronGuard } from "@/lib/cron/auth";
import { runCronJob } from "@/lib/cron/run";
import { getDatabaseUrl } from "@/lib/db/env";
import { cleanUpChats } from "@/lib/services/chat-cleanup";

/**
 * Hostinger cron, daily at 20:45 UTC = 2:15 IST (03-data-model §7, P9-T13, 06 §19.5): chats of
 * bookings that ended 180 days ago or more are deleted, photos included. `x-cron-secret` required.
 * Answers `{ bookings, messages, photos }`; safe to run twice.
 */
export async function GET(request: Request) {
  const denied = cronGuard(request);
  if (denied) return denied;
  if (!getDatabaseUrl()) return json({ error: "NO_DATABASE" }, 503);
  return json(await runCronJob("chat-cleanup", () => cleanUpChats()), 200);
}

export const POST = GET;

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
