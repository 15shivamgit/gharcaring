import { getActiveSession } from "@/lib/auth/session";
import { getOpenOfferForMechanic } from "@/lib/data/offers";
import { isAppError } from "@/lib/errors";
import { advanceOwnOverdueOffers } from "@/lib/services/dispatch";
import { createRateLimiter } from "@/lib/utils/rate-limit";

/**
 * The partner app's offer poll (P4-T08, 03 §5): every ~10 s while online and visible. First this
 * mechanic's own overdue offers move on to the next mechanic, then `{ offer }` — the live offer
 * or null. No session → 401; not a mechanic → 403; > 20 a minute → 429. Never cached.
 */

const perUser = createRateLimiter({ limit: 20, windowMs: 60_000 });

export async function GET() {
  const session = await getActiveSession();
  if (!session) return json({ error: "UNAUTHENTICATED" }, 401);
  if (session.actor.role !== "mechanic") return json({ error: "FORBIDDEN" }, 403);
  if (!perUser(session.userId)) return json({ error: "RATE_LIMITED" }, 429);

  try {
    await advanceOwnOverdueOffers(session.actor).catch((error: unknown) => {
      console.error("[dispatch] offer poll round failed", error instanceof Error ? error.message : error);
    });
    return json({ offer: await getOpenOfferForMechanic(session.actor) }, 200);
  } catch (error) {
    if (isAppError(error) && error.code === "FORBIDDEN") return json({ error: "FORBIDDEN" }, 403);
    throw error;
  }
}

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
