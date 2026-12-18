import { getActiveSession } from "@/lib/auth/session";
import { searchPlaces } from "@/lib/maps/cached";
import { mapsJson, mapsUnavailable } from "@/lib/maps/http";
import { parseAutocomplete } from "@/lib/maps/requests";
import { createRateLimiter } from "@/lib/utils/rate-limit";
import { clientIp } from "@/lib/utils/request";

/**
 * Place search for the address picker (P4-T02, 05 §4): `?city=<key>&q=<3–80 characters>` →
 * `{ suggestions }` within 15 km of the city, nearest first. Signed-in users only (401); bad input
 * 400; over 60 a minute per user or 120 per IP 429; maps off or vendor failed 503.
 */

const perUser = createRateLimiter({ limit: 60, windowMs: 60_000 });
const perIp = createRateLimiter({ limit: 120, windowMs: 60_000 });

export async function GET(request: Request) {
  const session = await getActiveSession();
  if (!session) return mapsJson({ error: "UNAUTHENTICATED" }, 401);
  const input = parseAutocomplete(new URL(request.url));
  if (!input) return mapsJson({ error: "VALIDATION" }, 400);
  if (!perIp(clientIp(request.headers)) || !perUser(session.userId)) return mapsJson({ error: "RATE_LIMITED" }, 429);

  const result = await searchPlaces(input.city, input.q);
  if (!result?.ok) return mapsUnavailable("autocomplete", result ? result.error : null);
  return mapsJson({ suggestions: result.value }, 200, 300);
}
