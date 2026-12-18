import { getActiveSession } from "@/lib/auth/session";
import { getMapsProvider } from "@/lib/maps";
import { mapsJson, mapsUnavailable } from "@/lib/maps/http";
import { parseStaticMap } from "@/lib/maps/requests";
import { createRateLimiter } from "@/lib/utils/rate-limit";

/**
 * A small map image with a pin (P4-T02, 05 §4) for the booking summary and job card:
 * `?lat&lng&zoom=12–18&w=80–640&h=80–640&mode=light|dark` → PNG. Served from our own origin so the
 * server key never reaches the browser; the browser keeps it a day. Signed-in users only (401);
 * bad input 400; over 60 a minute 429; maps off or vendor failed 503.
 */

const perUser = createRateLimiter({ limit: 60, windowMs: 60_000 });

export async function GET(request: Request) {
  const session = await getActiveSession();
  if (!session) return mapsJson({ error: "UNAUTHENTICATED" }, 401);
  const input = parseStaticMap(new URL(request.url));
  if (!input) return mapsJson({ error: "VALIDATION" }, 400);
  if (!perUser(session.userId)) return mapsJson({ error: "RATE_LIMITED" }, 429);

  const provider = getMapsProvider();
  if (!provider) return mapsUnavailable("static", null);
  const result = await provider.staticMap(input);
  if (!result.ok) return mapsUnavailable("static", result.error);
  return new Response(result.value.bytes, {
    headers: { "Content-Type": result.value.contentType, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" },
  });
}
