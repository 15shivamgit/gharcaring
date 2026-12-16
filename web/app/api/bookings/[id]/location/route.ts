import type { NextRequest } from "next/server";
import { getActiveSession } from "@/lib/auth/session";
import { getJourneyLocation } from "@/lib/data/tracking";
import { isAppError } from "@/lib/errors";
import { shareJourneyLocation } from "@/lib/services/tracking";
import { createRateLimiter } from "@/lib/utils/rate-limit";
import { readTextCapped } from "@/lib/utils/request";

/**
 * The mechanic's live position for a booking (P5-T01, 07-module-live-tracking §2, §7; ADR-030 §6:
 * HTTP polling instead of WebSockets).
 *   POST `{ lat, lng, heading, speed, accuracy }` from the assigned mechanic's phone every ~10 s
 *        while `on_the_way` / `arrived` → `{ saved, status }` (the app stops once the status moves on).
 *   GET  for the booking's customer, mechanic or staff → `{ status, position, updatedAt }`, the
 *        position only in those two statuses.
 * No session → 401; not your booking → 404 (the same as a missing one, so ids can't be probed); a
 * non-mechanic posting → 403; bad body → 400; more than 20 posts or 30 reads a minute → 429.
 * Never cached.
 */

const MAX_BODY = 512;
const postsPerUser = createRateLimiter({ limit: 20, windowMs: 60_000 });
const readsPerUser = createRateLimiter({ limit: 30, windowMs: 60_000 });

export async function GET(_request: NextRequest, ctx: RouteContext<"/api/bookings/[id]/location">) {
  const { id } = await ctx.params;
  const session = await getActiveSession();
  if (!session) return json({ error: "UNAUTHENTICATED" }, 401);
  if (!readsPerUser(session.userId)) return json({ error: "RATE_LIMITED" }, 429);
  try {
    return json(await getJourneyLocation(session.actor, id), 200);
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: NextRequest, ctx: RouteContext<"/api/bookings/[id]/location">) {
  const { id } = await ctx.params;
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
  if (!postsPerUser(session.userId)) return json({ error: "RATE_LIMITED" }, 429);

  try {
    return json(await shareJourneyLocation(session.actor, id, body), 200);
  } catch (error) {
    return failure(error);
  }
}

function failure(error: unknown) {
  if (isAppError(error)) {
    if (error.code === "NOT_FOUND") return json({ error: "NOT_FOUND" }, 404);
    if (error.code === "FORBIDDEN") return json({ error: "FORBIDDEN" }, 403);
    if (error.code === "VALIDATION") return json({ error: "VALIDATION" }, 400);
  }
  throw error;
}

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
