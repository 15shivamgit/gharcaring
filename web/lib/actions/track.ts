"use server";

import { headers } from "next/headers";
import { trackBooking } from "@/lib/data/public-tracking";
import { getDatabaseUrl } from "@/lib/db/env";
import { isAppError } from "@/lib/errors";
import type { PublicTracking } from "@/lib/tracking/public";

/*
 * The public "Track booking" form (P6-T11). A Server Action (a POST), so the phone number never
 * goes in a URL or a log line. Only four answers: the status, a generic "not found", "too many
 * tries" and "that isn't a booking ID / phone number".
 */

export type TrackResult = { ok: true; booking: PublicTracking } | { ok: false; code: "NOT_FOUND" | "RATE_LIMITED" | "INVALID_CODE" | "INVALID_PHONE" | "UNAVAILABLE" };

/** The visitor's IP as the proxy in front of the app reports it (Hostinger / local). */
async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
}

export async function trackBookingAction(code: unknown, phone: unknown): Promise<TrackResult> {
  if (!getDatabaseUrl()) return { ok: false, code: "UNAVAILABLE" };
  try {
    const booking = await trackBooking({ code: typeof code === "string" ? code : "", phone: typeof phone === "string" ? phone : "" }, { ip: await clientIp() });
    return { ok: true, booking };
  } catch (error) {
    if (isAppError(error)) {
      if (error.code === "VALIDATION") return { ok: false, code: error.message === "phone" ? "INVALID_PHONE" : "INVALID_CODE" };
      if (error.code === "RATE_LIMITED") return { ok: false, code: "RATE_LIMITED" };
      if (error.code === "NOT_FOUND") return { ok: false, code: "NOT_FOUND" };
    }
    console.error("[track] lookup failed", error instanceof Error ? error.message : error);
    return { ok: false, code: "UNAVAILABLE" };
  }
}
