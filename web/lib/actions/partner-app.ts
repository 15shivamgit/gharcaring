"use server";

import { getSession } from "@/lib/auth/session";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { setOnline } from "@/lib/services/mechanics";

/*
 * The working partner app (P3-T06). Rules live in lib/services/mechanics.ts.
 */

export type OnlineResult = { ok: true; isOnline: boolean } | { ok: false; code: ErrorCode | "generic" };

/** The Online/Offline switch on partner home. */
export async function setOnlineAction(isOnline: unknown): Promise<OnlineResult> {
  const session = await getSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    return { ok: true, isOnline: await setOnline(session.actor, isOnline) };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[partner-app] setOnline failed", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
}
