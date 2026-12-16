"use server";

import { headers } from "next/headers";
import { getActiveSession } from "@/lib/auth/session";
import { deleteOwnPushSubscription, saveOwnPushSubscription } from "@/lib/data/notifications";
import { sendTestPush, type TestPushResult } from "@/lib/services/push";
import { isAppError, type ErrorCode } from "@/lib/errors";

/*
 * Push notifications on this phone (P6-T02): save / remove the browser's subscription for the
 * signed-in user, and the profile's test notification. Any signed-in role.
 */

export type PushActionResult = { ok: true } | { ok: false; code: ErrorCode | "generic" };
export type TestPushActionResult = { ok: true; result: TestPushResult } | { ok: false; code: ErrorCode | "generic" };

async function run<T>(name: string, work: (actor: NonNullable<Awaited<ReturnType<typeof getActiveSession>>>["actor"]) => Promise<T>) {
  const session = await getActiveSession();
  if (!session) return { ok: false as const, code: "UNAUTHENTICATED" as const };
  try {
    return { ok: true as const, value: await work(session.actor) };
  } catch (error) {
    if (isAppError(error)) return { ok: false as const, code: error.code };
    console.error(`[push] ${name} failed`, error instanceof Error ? error.message : error);
    return { ok: false as const, code: "generic" as const };
  }
}

/** `PushSubscription.toJSON()` plus `app` (customer / partner). */
export async function savePushSubscriptionAction(subscription: unknown): Promise<PushActionResult> {
  const userAgent = (await headers()).get("user-agent");
  const r = await run("save", (actor) => saveOwnPushSubscription(actor, subscription, { userAgent }));
  return r.ok ? { ok: true } : r;
}

export async function deletePushSubscriptionAction(endpoint: unknown): Promise<PushActionResult> {
  const r = await run("delete", (actor) => deleteOwnPushSubscription(actor, endpoint));
  return r.ok ? { ok: true } : r;
}

export async function sendTestPushAction(endpoint: unknown): Promise<TestPushActionResult> {
  const r = await run("test", (actor) => sendTestPush(actor, endpoint));
  return r.ok ? { ok: true, result: r.value } : r;
}
