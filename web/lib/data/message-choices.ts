import "server-only";
import { and, eq, isNull, or } from "drizzle-orm";
import { requireDb, type Db, type Tx } from "@/lib/db/client";
import { marketingSubscribers, profiles } from "@/lib/db/schema";
import type { Actor } from "@/lib/auth/actor";
import { AppError } from "@/lib/errors";
import { consentAudience } from "@/lib/legal/consent";
import { asksMarketing, type MessageChoices } from "@/lib/privacy/message-choices";

/*
 * Message choices (P8-T01, guides/05 §5.2): "Offers and tips" is the phone's live
 * `marketing_subscribers` row (it may come from a website form), "Updates on WhatsApp" is
 * `profiles.whatsapp_opt_in_at`.
 */

/** Since when the user gets each kind of message (null = off). */
export type MessageChoiceTimes = { marketingSince: Date | null; whatsappSince: Date | null };

/** The live (not unsubscribed) marketing row of this user or phone, if any. */
export async function liveMarketingRow(q: Db | Tx, userId: string, phone: string) {
  const [row] = await q
    .select({ id: marketingSubscribers.id, consentAt: marketingSubscribers.consentAt })
    .from(marketingSubscribers)
    .where(and(or(eq(marketingSubscribers.phone, phone), eq(marketingSubscribers.userId, userId)), isNull(marketingSubscribers.unsubscribedAt)))
    .limit(1);
  return row ?? null;
}

/** Both choices with their times, for one profile (no permission check: callers check). */
export async function messageChoiceTimes(userId: string): Promise<MessageChoiceTimes> {
  const db = requireDb();
  const [profile] = await db.select({ phone: profiles.phone, whatsappOptInAt: profiles.whatsappOptInAt }).from(profiles).where(eq(profiles.id, userId));
  if (!profile) return { marketingSince: null, whatsappSince: null };
  const row = await liveMarketingRow(db, userId, profile.phone);
  return { marketingSince: row?.consentAt ?? null, whatsappSince: profile.whatsappOptInAt };
}

/** A user's choices as they are now: the boxes start ticked like this (partners never get offers). */
export async function messageChoicesOf(userId: string, role: string | null): Promise<MessageChoices> {
  const times = await messageChoiceTimes(userId);
  return { marketing: asksMarketing(role) && times.marketingSince !== null, whatsapp: times.whatsappSince !== null };
}

/** The signed-in customer's or partner's choices. */
export async function getOwnMessageChoices(actor: Actor): Promise<MessageChoices> {
  if (!consentAudience(actor.role)) throw new AppError("FORBIDDEN");
  return messageChoicesOf(actor.userId, actor.role);
}
