import type { NextRequest } from "next/server";
import { getActiveSession } from "@/lib/auth/session";
import { isAppError } from "@/lib/errors";
import { chatUnread, readChat } from "@/lib/services/chat";
import { parseAfter, parseSince } from "@/lib/validation/chat";

/**
 * The booking's chat for polling (P9-T11, 06 §19.1; ADR-030: HTTP polling, no WebSockets).
 * `?after={id}` → the messages after it (none: the newest 200), and marks them read; with
 * `&since={rev}` also those hidden, shown again or deleted since that answer (P9-T13);
 * `?unread=1` → `{ open, unread }` for the badge. Never cached. No session → 401; not a party
 * allowed to read → 404 (same as a missing booking).
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/bookings/[id]/chat">) {
  const { id } = await ctx.params;
  const session = await getActiveSession();
  if (!session) return json({ error: "UNAUTHENTICATED" }, 401);
  const query = request.nextUrl.searchParams;
  try {
    if (query.get("unread") === "1") return json(await chatUnread(session.actor, id), 200);
    return json(await readChat(session.actor, id, parseAfter(query.get("after")), { since: parseSince(query.get("since")) }), 200);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") return json({ error: "NOT_FOUND" }, 404);
    throw error;
  }
}

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
