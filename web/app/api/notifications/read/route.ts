import { getActiveSession } from "@/lib/auth/session";
import { countOwnUnread, markOwnNotificationsRead } from "@/lib/data/notifications";
import { isAppError } from "@/lib/errors";
import { createRateLimiter } from "@/lib/utils/rate-limit";
import { readTextCapped } from "@/lib/utils/request";

/**
 * Marks the caller's notifications read (P6-T04, 03 §5): `{ ids }` — a tap on one, up to 100,
 * others' ids skipped — or `{}` for "Mark all read". Answers `{ unread }` for the badge.
 * No session → 401; bad body → 400; > 30 a minute → 429. Never cached.
 */

const MAX_BODY = 4096;
const perUser = createRateLimiter({ limit: 30, windowMs: 60_000 });

export async function POST(request: Request) {
  const session = await getActiveSession();
  if (!session) return json({ error: "UNAUTHENTICATED" }, 401);

  const text = await readTextCapped(request, MAX_BODY);
  if (text === null) return json({ error: "VALIDATION" }, 400);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: "VALIDATION" }, 400);
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return json({ error: "VALIDATION" }, 400);
  if (!perUser(session.userId)) return json({ error: "RATE_LIMITED" }, 429);

  try {
    await markOwnNotificationsRead(session.actor, (body as { ids?: unknown }).ids);
  } catch (error) {
    if (isAppError(error) && error.code === "VALIDATION") return json({ error: "VALIDATION" }, 400);
    throw error;
  }
  return json({ unread: await countOwnUnread(session.actor) }, 200);
}

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
