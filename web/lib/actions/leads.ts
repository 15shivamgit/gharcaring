"use server";

import { headers } from "next/headers";
import { getActiveSession } from "@/lib/auth/session";
import { getDatabaseUrl } from "@/lib/db/env";
import { isAppError } from "@/lib/errors";
import { clientIp } from "@/lib/utils/request";
import { submitLead } from "@/lib/services/leads";

/*
 * The public lead forms (AC-T23, 09 §6.7b): contact, call back, partner enquiry. A Server Action
 * (a POST), so the phone number never goes in a URL or a log line.
 */

export type LeadFormResult = { ok: true } | { ok: false; code: "VALIDATION"; field: string } | { ok: false; code: "RATE_LIMITED" | "UNAVAILABLE" };

/** The visitor's IP as the proxy in front of the app reports it (lib/utils/request). */
async function visitorIp(): Promise<string> {
  return clientIp(await headers());
}

export async function submitLeadAction(input: unknown): Promise<LeadFormResult> {
  if (!getDatabaseUrl()) return { ok: false, code: "UNAVAILABLE" };
  try {
    const session = await getActiveSession();
    await submitLead(input, { ip: await visitorIp(), userId: session?.actor.userId ?? null });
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
