import { getActiveSession } from "@/lib/auth/session";
import { placeAt } from "@/lib/maps/cached";
import { mapsJson, mapsUnavailable } from "@/lib/maps/http";
import { parsePoint } from "@/lib/maps/requests";
import { createRateLimiter } from "@/lib/utils/rate-limit";

/**
 * What is at a pin (P4-T02, 05 §4): `?lat&lng` (inside India) → `{ place: { area, locality,
 * district, pincode } | null }`, a suggestion only — never overwrites what the customer typed.
 * Signed-in users only (401); bad input 400; over 30 a minute 429; maps off or vendor failed 503.
 */

const perUser = createRateLimiter({ limit: 30, windowMs: 60_000 });

export async function GET(request: Request) {
  const session = await getActiveSession();
  if (!session) return mapsJson({ error: "UNAUTHENTICATED" }, 401);
  const point = parsePoint(new URL(request.url));
  if (!point) return mapsJson({ error: "VALIDATION" }, 400);
  if (!perUser(session.userId)) return mapsJson({ error: "RATE_LIMITED" }, 429);

  const result = await placeAt(point.lat, point.lng);
  if (!result?.ok) return mapsUnavailable("reverse", result ? result.error : null);
  return mapsJson({ place: result.value }, 200, 3600);
}
