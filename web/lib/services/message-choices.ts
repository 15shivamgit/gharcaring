import "server-only";
import { and, eq, isNull, or, sql } from "drizzle-orm";
import { uuidv7 } from "@/lib/db/ids";
import { requireDb, type Tx } from "@/lib/db/client";
import { withTxRetry } from "@/lib/db/retry";
import { marketingSubscribers, profiles } from "@/lib/db/schema";
import type { Actor } from "@/lib/auth/actor";
import { AppError } from "@/lib/errors";
import { liveMarketingRow } from "@/lib/data/message-choices";
import { consentAudience } from "@/lib/legal/consent";
import { asksMarketing, nextOptInAt } from "@/lib/privacy/message-choices";
import { messageChoicesInput } from "@/lib/validation/message-choices";

/*
 * Saving the message choices (P8-T01, guides/05 §5.2) from sign-up, the re-consent sheet and the
 * profile. The state becomes exactly what the boxes say; a choice that didn't change keeps its
 * consent time.
 */

/** The marketing subscriber source for the customer app's box. */
export const APP_SOURCE = "app";

async function setMarketing(tx: Tx, userId: string, phone: string, on: boolean, now: Date) {
  const live = await liveMarketingRow(tx, userId, phone);
  if (on) {
    if (live) return;
    // One row per phone: opting in again re-subscribes it and records the new consent.
    await tx
      .insert(marketingSubscribers)
      .values({ id: uuidv7(), userId, phone, channels: ["whatsapp", "sms"], consentAt: now, source: APP_SOURCE })
      .onDuplicateKeyUpdate({
        set: {
          channels: sql`JSON_ARRAY('whatsapp', 'sms')`,
          consentAt: now,
          source: APP_SOURCE,
          unsubscribedAt: null,
          unsubscribedBy: null,
          userId: sql`COALESCE(${marketingSubscribers.userId}, ${userId})`,
        },
      });
    return;
  }
  if (!live) return;
  await tx
    .update(marketingSubscribers)
    .set({ unsubscribedAt: now, unsubscribedBy: userId })
    .where(and(or(eq(marketingSubscribers.phone, phone), eq(marketingSubscribers.userId, userId)), isNull(marketingSubscribers.unsubscribedAt)));
}

/** The signed-in customer or partner saves both choices (partners: the marketing box is ignored). */
export async function saveMessageChoices(actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<void> {
  if (!consentAudience(actor.role)) throw new AppError("FORBIDDEN");
  const parsed = messageChoicesInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION");
  const choices = parsed.data;
  const id = actor.userId;
  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [profile] = await tx
        .select({ phone: profiles.phone, whatsappOptInAt: profiles.whatsappOptInAt, deletedAt: profiles.deletedAt })
        .from(profiles)
        .where(eq(profiles.id, id))
        .for("update");
      if (!profile) throw new AppError("NOT_FOUND");
      if (profile.deletedAt) throw new AppError("ACCOUNT_DELETED");
      const optIn = nextOptInAt(profile.whatsappOptInAt, choices.whatsapp, now);
      if (optIn !== profile.whatsappOptInAt) await tx.update(profiles).set({ whatsappOptInAt: optIn }).where(eq(profiles.id, id));
      if (asksMarketing(actor.role)) await setMarketing(tx, id, profile.phone, choices.marketing, now);
    }),
  );
}
