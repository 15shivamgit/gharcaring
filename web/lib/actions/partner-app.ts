"use server";

import { refresh } from "next/cache";
import { getActiveSession } from "@/lib/auth/session";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { respondOffer } from "@/lib/services/dispatch";
import { setOnline, setWeeklySchedule } from "@/lib/services/mechanics";
import { acknowledgeWarning } from "@/lib/services/mechanic-quality";

/*
 * The working partner app (P3-T06, P4-T08). Rules live in lib/services/mechanics.ts and
 * lib/services/dispatch.ts.
 */

export type OnlineResult = { ok: true; isOnline: boolean } | { ok: false; code: ErrorCode | "generic" };

/** The Online/Offline switch on partner home. */
export async function setOnlineAction(isOnline: unknown): Promise<OnlineResult> {
  const session = await getActiveSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    return { ok: true, isOnline: await setOnline(session.actor, isOnline) };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[partner-app] setOnline failed", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
}

export type ScheduleResult = { ok: true } | { ok: false; code: ErrorCode | "generic" };

/** Profile → Working hours → Save (P9-T03): `off` = the "weekday:slot" values turned off. */
export async function setWeeklyScheduleAction(off: unknown): Promise<ScheduleResult> {
  const session = await getActiveSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    await setWeeklySchedule(session.actor, { off });
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[partner-app] setWeeklySchedule failed", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
  refresh();
  return { ok: true };
}

export type AckResult = { ok: true } | { ok: false; code: ErrorCode | "generic" };

/** "I understand" on a quality warning (AC-T06). */
export async function acknowledgeWarningAction(warningId: unknown): Promise<AckResult> {
  const session = await getActiveSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    await acknowledgeWarning(session.actor, warningId);
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[partner-app] acknowledgeWarning failed", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
  refresh();
  return { ok: true };
}

export type OfferAnswer = { ok: true; bookingId: string; status: "assigned" | "rejected" } | { ok: false; code: ErrorCode | "generic" };

/** Accept / Reject on the offer screen (P4-T08). Accepting refreshes the partner screens (a new job). */
export async function respondOfferAction(offerId: unknown, accept: unknown): Promise<OfferAnswer> {
  const session = await getActiveSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    const result = await respondOffer(session.actor, offerId, accept);
    if (result.status === "assigned") refresh();
    return { ok: true, ...result };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[partner-app] respondOffer failed", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
}
