import { getSession } from "@/lib/auth/session";
import { isAppError } from "@/lib/errors";
import { updateMechanicLocation } from "@/lib/services/locations";
import { createRateLimiter } from "@/lib/utils/rate-limit";

/**
 * The partner app's last-known location (P4-T06, 07-module-live-tracking §3): one fix a minute
 * while online. Answers `{ saved, online }`; `online: false` tells the app to stop and show
 * Offline. No session → 401; not a mechanic → 403; bad body → 400; > 10 a minute → 429.
 */

const MAX_BODY = 512;
const perUser = createRateLimiter({ limit: 10, windowMs: 60_000 });

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return json({ error: "UNAUTHENTICATED" }, 401);

  const text = await request.text();
  if (text.length > MAX_BODY) return json({ error: "VALIDATION" }, 400);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: "VALIDATION" }, 400);
  }
  if (!perUser(session.userId)) return json({ error: "RATE_LIMITED" }, 429);

  try {
    return json(await updateMechanicLocation(session.actor, body), 200);
  } catch (error) {
    if (isAppError(error) && error.code === "VALIDATION") return json({ error: "VALIDATION" }, 400);
    if (isAppError(error) && error.code === "FORBIDDEN") return json({ error: "FORBIDDEN" }, 403);
    throw error;
  }
}

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
