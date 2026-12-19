import type { NextRequest } from "next/server";
import { getActiveSession } from "@/lib/auth/session";
import { isAppError } from "@/lib/errors";
import { getJourneyRoute } from "@/lib/services/routes";
import { createRateLimiter } from "@/lib/utils/rate-limit";

/**
 * The trip's route (P5-T04, 07 §5): GET for the booking's customer, mechanic or staff →
 * `{ status, route }`, the route only while `on_the_way`. The server decides when Directions is
 * asked (≤ 6 per booking), so polling this costs no provider calls by itself.
 * No session → 401; not your booking → 404; more than 12 reads a minute → 429. Never cached.
 */

const readsPerUser = createRateLimiter({ limit: 12, windowMs: 60_000 });

export async function GET(_request: NextRequest, ctx: RouteContext<"/api/bookings/[id]/route">) {
  const { id } = await ctx.params;
  const session = await getActiveSession();
  if (!session) return json({ error: "UNAUTHENTICATED" }, 401);
  if (!readsPerUser(session.userId)) return json({ error: "RATE_LIMITED" }, 429);
  try {
    return json(await getJourneyRoute(session.actor, id), 200);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") return json({ error: "NOT_FOUND" }, 404);
    throw error;
  }
}

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
