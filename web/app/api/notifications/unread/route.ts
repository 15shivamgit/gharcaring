import { getActiveSession } from "@/lib/auth/session";
import { countOwnUnread } from "@/lib/data/notifications";
import { createRateLimiter } from "@/lib/utils/rate-limit";

/**
 * The Alerts tab's badge (P6-T04, 03 §5): `{ unread }`, the caller's unread notifications. The apps
 * ask when they open, every 60 s while visible and when they come back into view. No session →
 * 401; > 30 a minute → 429. Never cached.
 */

const perUser = createRateLimiter({ limit: 30, windowMs: 60_000 });

export async function GET() {
  const session = await getActiveSession();
  if (!session) return json({ error: "UNAUTHENTICATED" }, 401);
  if (!perUser(session.userId)) return json({ error: "RATE_LIMITED" }, 429);
  return json({ unread: await countOwnUnread(session.actor) }, 200);
}

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
