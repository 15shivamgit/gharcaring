"use server";

import { headers } from "next/headers";
import { getSession } from "@/lib/auth/session";
import { getDatabaseUrl } from "@/lib/db/env";
import { isAppError } from "@/lib/errors";
import { submitLead } from "@/lib/services/leads";

/*
 * The public lead forms (AC-T23, 09 §6.7b): contact, call back, partner enquiry. A Server Action
 * (a POST), so the phone number never goes in a URL or a log line.
 */

export type LeadFormResult = { ok: true } | { ok: false; code: "VALIDATION"; field: string } | { ok: false; code: "RATE_LIMITED" | "UNAVAILABLE" };

/** The visitor's IP as the proxy in front of the app reports it (Hostinger / local). */
async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
}

export async function submitLeadAction(input: unknown): Promise<LeadFormResult> {
  if (!getDatabaseUrl()) return { ok: false, code: "UNAVAILABLE" };
  try {
    const session = await getSession();
    await submitLead(input, { ip: await clientIp(), userId: session?.actor.userId ?? null });
    return { ok: true };
  } catch (error) {
    if (isAppError(error)) {
      if (error.code === "VALIDATION") return { ok: false, code: "VALIDATION", field: error.message };
      if (error.code === "RATE_LIMITED") return { ok: false, code: "RATE_LIMITED" };
    }
    console.error("[leads] submit failed", error instanceof Error ? error.message : error);
    return { ok: false, code: "UNAVAILABLE" };
  }
}
