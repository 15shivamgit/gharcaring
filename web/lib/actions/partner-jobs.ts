"use server";

import { refresh } from "next/cache";
import { getActiveSession } from "@/lib/auth/session";
import type { Actor } from "@/lib/auth/actor";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { completeJob, finishPlanVisit, markArrived, recordPayment, reviseEstimate, startJourney, submitEstimate, verifyStartOtp } from "@/lib/services/jobs";
import { payScrapOffer, submitScrapOffer } from "@/lib/services/scrap";

/*
 * The job detail's step buttons (P3-T08–T10). Every rule lives in lib/services/jobs.ts; these only
 * attach the session, map errors to codes and refresh the page after a change.
 */

export type JobActionResult = { ok: true } | { ok: false; code: ErrorCode | "generic" };

async function run(name: string, work: (actor: Actor) => Promise<unknown>): Promise<JobActionResult> {
  const session = await getActiveSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    await work(session.actor);
  } catch (error) {
    if (isAppError(error)) {
      // A wrong start code is saved (tries left changed), so the page needs fresh data too.
      if (error.code === "OTP_INVALID" || error.code === "OTP_LOCKED") refresh();
      return { ok: false, code: error.code };
    }
    console.error(`[partner-jobs] ${name} failed`, error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
  refresh();
  return { ok: true };
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

export async function startJourneyAction(bookingId: unknown): Promise<JobActionResult> {
  return run("startJourney", (actor) => startJourney(actor, str(bookingId)));
}

/** `position` is the phone's GPS fix, or null when it couldn't be read. */
export async function markArrivedAction(bookingId: unknown, position: unknown): Promise<JobActionResult> {
  return run("markArrived", (actor) => markArrived(actor, str(bookingId), position));
}

export async function verifyStartOtpAction(bookingId: unknown, otp: unknown): Promise<JobActionResult> {
  return run("verifyStartOtp", (actor) => verifyStartOtp(actor, str(bookingId), otp));
}

/** The estimate builder's Send (P3-T09). The total is computed by the service, never sent. */
export async function submitEstimateAction(bookingId: unknown, input: unknown): Promise<JobActionResult> {
  return run("submitEstimate", (actor) => submitEstimate(actor, str(bookingId), input as never));
}

/** Takes the sent estimate back so the builder can send a new one. */
/** Scrap pickup (P8-T18, 06 §16): the weighing, then "paid the customer". */
export async function submitScrapOfferAction(bookingId: unknown, input: unknown): Promise<JobActionResult> {
  return run("submitScrapOffer", (actor) => submitScrapOffer(actor, str(bookingId), input as never));
}

export async function payScrapOfferAction(bookingId: unknown, method: unknown, amountPaise: unknown): Promise<JobActionResult> {
  return run("payScrapOffer", (actor) => payScrapOffer(actor, str(bookingId), method, amountPaise));
}

export async function reviseEstimateAction(bookingId: unknown): Promise<JobActionResult> {
  return run("reviseEstimate", (actor) => reviseEstimate(actor, str(bookingId)));
}

/**
 * The collect sheet's "Received ₹X" (P3-T10): `in_repair` → completes the job; `completed` and
 * unpaid → records the inspection fee; `finish` → a plan visit with nothing to repair (P9-T09).
 * The service checks the amount against what is due.
 */
export async function collectPaymentAction(
  bookingId: unknown,
  mode: unknown,
  method: unknown,
  amountPaise: unknown,
  paidTo: unknown,
): Promise<JobActionResult> {
  const id = str(bookingId);
  if (mode === "record") return run("recordPayment", (actor) => recordPayment(actor, id, method, amountPaise, paidTo));
  if (mode === "finish") return run("finishPlanVisit", (actor) => finishPlanVisit(actor, id, method, amountPaise, paidTo));
  return run("completeJob", (actor) => completeJob(actor, id, method, amountPaise, paidTo));
}
