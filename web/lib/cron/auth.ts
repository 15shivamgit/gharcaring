import { createHash, timingSafeEqual } from "node:crypto";

/*
 * Hostinger cron → /api/cron/<job> (03-data-model §7, ADR-030): every job route checks the
 * `x-cron-secret` header against CRON_SECRET first. A server without a proper secret (unset or
 * shorter than 32 characters) never runs jobs.
 */

export const CRON_SECRET_HEADER = "x-cron-secret";
const MIN_SECRET_LENGTH = 32;

export type CronAuth = "ok" | "unauthorized" | "not_configured";

/** Constant-time compare (hashes first, so lengths don't leak either). */
export function checkCronSecret(header: string | null, secret: string | undefined = process.env.CRON_SECRET): CronAuth {
  if (!secret || secret.length < MIN_SECRET_LENGTH) return "not_configured";
  if (!header) return "unauthorized";
  const a = createHash("sha256").update(header).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b) ? "ok" : "unauthorized";
}

/** For a route: null when the caller may run the job, else the answer to send (401 / 503). */
export function cronGuard(request: Request): Response | null {
  const auth = checkCronSecret(request.headers.get(CRON_SECRET_HEADER));
  if (auth === "ok") return null;
  return Response.json(
    { error: auth === "not_configured" ? "CRON_NOT_CONFIGURED" : "UNAUTHENTICATED" },
    { status: auth === "not_configured" ? 503 : 401, headers: { "Cache-Control": "private, no-store" } },
  );
}
