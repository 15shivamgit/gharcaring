import { getDb } from "@/lib/db/client";
import { PIN_RE } from "@/lib/areas/pincode-import";
import { servedCity } from "@/lib/areas/cached";
import { clientIp } from "@/lib/utils/request";
import { createRateLimiter } from "@/lib/utils/rate-limit";

/**
 * "Do we serve my area?" (P4-T05, FR-A-12, 08 widget): `?pincode=851101` → `{ served, city }`.
 * Public (the marketing site, before login); a hint only — a booking is decided by the map pin.
 * Bad PIN 400; over 20 a minute per IP 429; no database 503.
 */

const perIp = createRateLimiter({ limit: 20, windowMs: 60_000 });

const json = (body: unknown, status: number) =>
  Response.json(body, { status, headers: { "Cache-Control": status === 200 ? "public, max-age=300" : "no-store" } });

export async function GET(request: Request) {
  const pincode = (new URL(request.url).searchParams.get("pincode") ?? "").replace(/\s+/g, "");
  if (!PIN_RE.test(pincode)) return json({ error: "VALIDATION" }, 400);
  if (!perIp(clientIp(request.headers))) return json({ error: "RATE_LIMITED" }, 429);
  if (!getDb()) return json({ error: "UNAVAILABLE" }, 503);
  const city = await servedCity(pincode);
  return json({ served: city !== null, city }, 200);
}
