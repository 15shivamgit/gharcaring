import type { NextRequest } from "next/server";
import { getActiveSession } from "@/lib/auth/session";
import { getBookingStatus } from "@/lib/data/bookings";
import { isAppError } from "@/lib/errors";
import { advanceDispatchIfDue } from "@/lib/services/dispatch";

/**
 * Booking status for polling (P2-T08, ADR-030 §6: HTTP polling instead of WebSockets).
 * `{ status, updatedAt, mechanic }`, never cached. No session → 401; a booking the caller
 * isn't part of → 404 (same as a missing one, so ids can't be probed). While the booking is
 * pending, the poll also moves dispatch on when an offer has run out (P4-T07, 06 §4).
 */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/bookings/[id]/status">) {
  const { id } = await ctx.params;
  const session = await getActiveSession();
  if (!session) return json({ error: "UNAUTHENTICATED" }, 401);
  try {
    const snapshot = await getBookingStatus(session.actor, id);
    if (snapshot.status === "pending") {
      const advanced = await advanceDispatchIfDue(id).catch((error: unknown) => {
        console.error("[dispatch] poll round failed", id, error instanceof Error ? error.message : error);
        return null;
      });
      if (advanced) return json(await getBookingStatus(session.actor, id), 200);
    }
    return json(snapshot, 200);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") return json({ error: "NOT_FOUND" }, 404);
    throw error;
  }
}

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
