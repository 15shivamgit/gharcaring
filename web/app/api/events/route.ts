import { EVENT_MAX_BYTES, eventPayload } from "@/lib/analytics/events";
import { recordEvent } from "@/lib/data/analytics";
import { getActiveSession } from "@/lib/auth/session";
import { getDatabaseUrl } from "@/lib/db/env";
import { createRateLimiter } from "@/lib/utils/rate-limit";
import { clientIp, readTextCapped } from "@/lib/utils/request";

/*
 * First-party analytics intake (P0-T12, ADR-018). Accepts one allow-listed event per request
 * (sent with navigator.sendBeacon), rate-limited per anonymous id and per IP.
 */

const perAnon = createRateLimiter({ limit: 60, windowMs: 60_000 });
const perIp = createRateLimiter({ limit: 300, windowMs: 60_000 });

export async function POST(request: Request) {
  const text = await readTextCapped(request, EVENT_MAX_BYTES);
  if (text === null) return new Response(null, { status: 413 });

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400 });
  }
  const parsed = eventPayload.safeParse(json);
  if (!parsed.success) return new Response(null, { status: 400 });

  if (!perIp(clientIp(request.headers)) || !perAnon(parsed.data.anonId)) return new Response(null, { status: 429 });
  if (!getDatabaseUrl()) return new Response(null, { status: 204 }); // no database: accept and drop

  const session = await getActiveSession().catch(() => null);
  try {
    await recordEvent(parsed.data, session?.userId ?? null);
  } catch (error) {
    console.error("[events] insert failed", error instanceof Error ? error.message : error);
    return new Response(null, { status: 503 });
  }
  return new Response(null, { status: 204 });
}
