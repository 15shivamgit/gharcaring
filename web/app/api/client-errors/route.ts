import { clientErrorIntake } from "@/lib/monitoring/intake";
import { createRateLimiter } from "@/lib/utils/rate-limit";
import { clientIp, readTextCapped } from "@/lib/utils/request";

/*
 * Browser error intake (P8-T08): reports from lib/monitoring/client.ts, same-origin only,
 * rate-limited per IP, masked and forwarded to Sentry. Always answers without a body.
 */

const perIp = createRateLimiter({ limit: 20, windowMs: 60_000 });

export async function POST(request: Request) {
  const status = await clientErrorIntake(request, { readText: (r) => readTextCapped(r, 8_000), allow: () => perIp(clientIp(request.headers)) });
  return new Response(null, { status });
}
