import "server-only";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { z } from "zod";
import { requireDb } from "@/lib/db/client";
import { profiles, pushSubscriptions } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { loadMessages } from "@/lib/i18n/messages";
import { pushMessage } from "@/lib/push/message";
import { sendPush } from "@/lib/push/send";
import { readVapidKeys, type VapidKeys } from "@/lib/push/vapid";

/*
 * The test push (P6-T02). Booking-event pushes and their outbox: lib/services/notify.ts (P6-T03).
 */

export type TestPushResult = "sent" | "too_soon" | "gone" | "failed" | "unavailable";

/** One test per phone per 30 s (a tap-happy user can't make us hammer the push service). */
export const TEST_PUSH_GAP_MS = 30_000;

/** An absolute link to our site (push notifications open it). */
export function siteUrl(path: string): string {
  return new URL(path, process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").href;
}

const endpointInput = z.string().min(1).max(1024);

/**
 * "Send a test notification" on the profile: a push to the caller's own subscription for this
 * phone, in their language, opening their profile (admins: the dashboard). A push service
 * answering 404/410 means the subscription is dead: its row goes and the phone must turn
 * notifications on again.
 */
export async function sendTestPush(
  actor: Actor,
  endpoint: unknown,
  { keys = readVapidKeys(), fetchImpl, now = new Date() }: { keys?: VapidKeys | null; fetchImpl?: typeof fetch; now?: Date } = {},
): Promise<TestPushResult> {
  const parsed = endpointInput.safeParse(endpoint);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
  if (!keys) return "unavailable";
  const db = requireDb();
  const [row] = await db
    .select({
      id: pushSubscriptions.id,
      endpoint: pushSubscriptions.endpoint,
      p256dh: pushSubscriptions.p256dh,
      auth: pushSubscriptions.auth,
      app: pushSubscriptions.app,
      locale: profiles.preferredLocale,
      role: profiles.role,
    })
    .from(pushSubscriptions)
    .innerJoin(profiles, eq(profiles.id, pushSubscriptions.userId))
    .where(and(eq(pushSubscriptions.userId, actor.userId), eq(pushSubscriptions.endpoint, parsed.data)))
    .limit(1);
  if (!row) throw new AppError("NOT_FOUND");

  // Claim the slot first, so two quick taps send one push.
  const [claim] = await db
    .update(pushSubscriptions)
    .set({ lastUsedAt: now })
    .where(
      and(
        eq(pushSubscriptions.id, row.id),
        or(isNull(pushSubscriptions.lastUsedAt), lt(pushSubscriptions.lastUsedAt, new Date(now.getTime() - TEST_PUSH_GAP_MS))),
      ),
    );
  if (claim.affectedRows === 0) return "too_soon";

  const t = (await loadMessages(row.locale)).push;
  // Where they turned it on: the partner or customer profile, or the admin dashboard (09 §4).
  const page = row.app === "partner" ? `/${row.locale}/partner/profile` : row.role === "admin" ? `/${row.locale}/admin` : `/${row.locale}/app/profile`;
  const message = pushMessage({ title: t.testTitle, body: t.testBody, navigate: siteUrl(page), lang: row.locale, tag: "test" });
  const result = await sendPush(keys, row, message, { ttlSeconds: 120, urgency: "high" }, { fetchImpl, now: now.getTime() });
  if (result.ok) return "sent";
  if (result.gone) {
    await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, row.id));
    return "gone";
  }
  console.error("[push] test push failed", result.status);
  return "failed";
}
