import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getBookingStatus } from "@/lib/data/bookings";
import { isAppError } from "@/lib/errors";

/**
 * Booking status for polling (P2-T08, ADR-030 §6: HTTP polling instead of WebSockets).
 * `{ status, updatedAt, mechanic }`, never cached. No session → 401; a booking the caller
 * isn't part of → 404 (same as a missing one, so ids can't be probed).
 */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/bookings/[id]/status">) {
  const { id } = await ctx.params;
  const session = await getSession();
  if (!session) return json({ error: "UNAUTHENTICATED" }, 401);
  try {
    return json(await getBookingStatus(session.actor, id), 200);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") return json({ error: "NOT_FOUND" }, 404);
    throw error;
  }
}

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
