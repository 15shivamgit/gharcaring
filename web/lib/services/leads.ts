import "server-only";
import { and, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { addresses, leadNotes, leads, marketingSubscribers, profiles, serviceCategories } from "@/lib/db/schema";
import { cityKeyOf, CITIES } from "@/lib/catalog/cities";
import { interestNote } from "@/lib/areas/rules";
import type { LeadStatus } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { OPEN_LEAD_STATUSES } from "@/lib/admin/lead-filters";
import { isLeadAssignee, requireLeadInScope } from "@/lib/data/admin-leads";
import { closeReasonInput, followUpAt, leadErrorField, leadNoteInput, publicLeadInput } from "@/lib/validation/lead";
import { writeAudit } from "./audit";
import { countTry } from "./rate-limit";

/*
 * Leads & subscribers (AC-T23, 09 §6.7b).
 *   submitLead          public forms: validate, honeypot, rate limit, store (+ marketing opt-in)
 *   notifyAreaInterest  booking step 2's "Notify me" (P4-T05): the customer's own address, once a month
 *   assignLead          lead.manage   someone with lead.view in the lead's city, or nobody
 *   setLeadStatus       lead.manage   contacted (also reopens a closed lead) / closed with a reason
 *   setLeadFollowUp     lead.manage   a time ahead → status follow_up
 *   addLeadNote         lead.manage   internal note (never edited or deleted)
 *   convertLeadTx       inside the assisted booking / onboarding transaction → converted + link
 *   unsubscribe         subscriber.manage
 * Each staff change checks the permission in the lead's city and writes its audit row in the
 * same transaction.
 */

export const LEAD_IP_LIMIT = 5;
export const LEAD_IP_WINDOW_MS = 60 * 60_000;
export const LEAD_PHONE_LIMIT = 3;
export const LEAD_PHONE_WINDOW_MS = 24 * 60 * 60_000;

const OPEN: readonly LeadStatus[] = OPEN_LEAD_STATUSES;

type Clock = { now?: Date };

/**
 * A public form's enquiry. VALIDATION (message = the field) · RATE_LIMITED. A filled honeypot is
 * answered like a success but nothing is stored (`stored: false`).
 */
export async function submitLead(input: unknown, { ip, userId = null, now = new Date() }: { ip: string; userId?: string | null } & Clock): Promise<{ stored: boolean }> {
  const parsed = publicLeadInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", leadErrorField(parsed.error));
  const lead = parsed.data;
  if (lead.honeypot) return { stored: false };

  const at = now.getTime();
  const byIp = await countTry(`lead:ip:${ip.slice(0, 64)}`, { now: at, windowMs: LEAD_IP_WINDOW_MS });
  const byPhone = await countTry(`lead:phone:${lead.phone}`, { now: at, windowMs: LEAD_PHONE_WINDOW_MS });
  if (byIp > LEAD_IP_LIMIT || byPhone > LEAD_PHONE_LIMIT) throw new AppError("RATE_LIMITED");

  const db = requireDb();
  const [service] = lead.service
    ? await db.select({ id: serviceCategories.id }).from(serviceCategories).where(eq(serviceCategories.slug, lead.service)).limit(1)
    : [];

  await db.transaction(async (tx) => {
    await tx.insert(leads).values({
      id: uuidv7(),
      type: lead.type,
      name: lead.name,
      phone: lead.phone,
      email: lead.email,
      city: lead.city,
      message: lead.message,
      serviceId: service?.id ?? null,
      source: lead.source,
      utm: lead.utm,
    });
    if (lead.marketing) {
      // One row per phone: opting in again re-subscribes and refreshes the consent time.
      await tx
        .insert(marketingSubscribers)
        .values({ id: uuidv7(), userId, phone: lead.phone, channels: ["whatsapp", "sms"], consentAt: now, source: lead.source })
        .onDuplicateKeyUpdate({
          set: {
            channels: sql`JSON_ARRAY('whatsapp', 'sms')`,
            consentAt: now,
            source: lead.source,
            unsubscribedAt: null,
            unsubscribedBy: null,
            userId: sql`COALESCE(${marketingSubscribers.userId}, ${userId})`,
          },
        });
    }
  });
  return { stored: true };
}

/** An open `area_interest` lead for the same phone this recently → no new one (03 "Notify me"). */
export const AREA_INTEREST_REPEAT_DAYS = 30;

/**
 * "Notify me when you launch here" from booking step 2 (P4-T05, 03 "Notify me"): an `area_interest`
 * lead with the customer's name and phone, the address's city (when it is ours) and PIN, and the
 * pin to ~1 km. NOT_FOUND for someone else's (or a deleted) address. `stored: false` when an open
 * one from the last 30 days already exists.
 */
export async function notifyAreaInterest(actor: Actor, addressId: string, { now = new Date() }: Clock = {}): Promise<{ stored: boolean }> {
  const db = requireDb();
  const [row] = await db
    .select({ city: addresses.city, pincode: addresses.pincode, lat: addresses.lat, lng: addresses.lng, name: profiles.fullName, phone: profiles.phone })
    .from(addresses)
    .innerJoin(profiles, eq(profiles.id, addresses.userId))
    .where(and(eq(addresses.id, addressId), eq(addresses.userId, actor.userId), isNull(addresses.deletedAt)))
    .limit(1);
  if (!row) throw new AppError("NOT_FOUND");

  const since = new Date(now.getTime() - AREA_INTEREST_REPEAT_DAYS * 24 * 60 * 60_000);
  const [open] = await db
    .select({ id: leads.id })
    .from(leads)
    .where(and(eq(leads.phone, row.phone), eq(leads.type, "area_interest"), inArray(leads.status, [...OPEN]), gte(leads.createdAt, since)))
    .limit(1);
  if (open) return { stored: false };

  const key = cityKeyOf(row.city);
  await db.insert(leads).values({
    id: uuidv7(),
    type: "area_interest",
    name: (row.name?.trim() || "—").slice(0, 80),
    phone: row.phone,
    city: key ? CITIES.find((c) => c.key === key)!.en : null,
    message: interestNote(row),
    source: "area_check",
    createdAt: now,
  });
  return { stored: true };
}

/** The lead row, locked for this transaction. */
async function lockLead(tx: Tx, leadId: string) {
  const [row] = await tx
    .select({ status: leads.status, assigneeId: leads.assigneeId, city: leads.city })
    .from(leads)
    .where(eq(leads.id, leadId))
    .for("update");
  return row!;
}

/** Assign to a staff member who may see the lead (or `null` to unassign). */
export async function assignLead(actor: Actor, leadId: string, assigneeId: string | null): Promise<void> {
  const scoped = await requireLeadInScope(actor, leadId, "lead.manage");
  if (assigneeId !== null && !(await isLeadAssignee(assigneeId, scoped.city))) throw new AppError("VALIDATION", "assignee");
  await requireDb().transaction(async (tx) => {
    const row = await lockLead(tx, leadId);
    if (row.assigneeId === assigneeId) return;
    await tx.update(leads).set({ assigneeId }).where(eq(leads.id, leadId));
    await writeAudit(tx, actor, { action: "lead.assign", targetTable: "leads", targetId: leadId, payload: { from: row.assigneeId, to: assigneeId } });
  });
}

/**
 * "Mark contacted" (an open lead; on a closed one it reopens it) or "Close" with a reason. A
 * converted lead stays as it is (INVALID_TRANSITION).
 */
export async function setLeadStatus(actor: Actor, leadId: string, to: unknown, reason?: unknown): Promise<void> {
  await requireLeadInScope(actor, leadId, "lead.manage");
  if (to !== "contacted" && to !== "closed") throw new AppError("VALIDATION", "status");
  const why = to === "closed" ? closeReasonInput.safeParse(reason) : null;
  if (why && !why.success) throw new AppError("VALIDATION", "reason");
  await requireDb().transaction(async (tx) => {
    const row = await lockLead(tx, leadId);
    if (row.status === to) return;
    if (row.status === "converted" || (to === "closed" && !OPEN.includes(row.status))) throw new AppError("INVALID_TRANSITION");
    await tx
      .update(leads)
      .set(to === "closed" ? { status: "closed", closedReason: why!.data!, followUpAt: null } : { status: "contacted", closedReason: null })
      .where(eq(leads.id, leadId));
    await writeAudit(tx, actor, {
      action: "lead.status",
      targetTable: "leads",
      targetId: leadId,
      payload: { from: row.status, to, ...(why?.data ? { reason: why.data } : {}) },
    });
  });
}

/** A follow-up time (India time, "YYYY-MM-DDTHH:mm") on an open lead → status follow_up. */
export async function setLeadFollowUp(actor: Actor, leadId: string, at: unknown, { now = new Date() }: Clock = {}): Promise<void> {
  await requireLeadInScope(actor, leadId, "lead.manage");
  const when = followUpAt(at, now);
  if (!when) throw new AppError("VALIDATION", "followUp");
  await requireDb().transaction(async (tx) => {
    const row = await lockLead(tx, leadId);
    if (!OPEN.includes(row.status)) throw new AppError("INVALID_TRANSITION");
    await tx.update(leads).set({ status: "follow_up", followUpAt: when }).where(eq(leads.id, leadId));
    await writeAudit(tx, actor, { action: "lead.follow_up", targetTable: "leads", targetId: leadId, payload: { from: row.status, at: when.toISOString() } });
  });
}

export async function addLeadNote(actor: Actor, leadId: string, body: unknown): Promise<void> {
  await requireLeadInScope(actor, leadId, "lead.manage");
  const text = leadNoteInput.safeParse(body);
  if (!text.success) throw new AppError("VALIDATION", "note");
  await requireDb().transaction(async (tx) => {
    await tx.insert(leadNotes).values({ id: uuidv7(), leadId, authorId: actor.userId, body: text.data });
    await writeAudit(tx, actor, { action: "lead.note", targetTable: "leads", targetId: leadId, payload: { length: text.data.length } });
  });
}

/**
 * Marks the lead converted, linked to the booking or the partner, inside the transaction that made
 * them. Quietly does nothing when the lead is missing, out of this staff member's `lead.manage`
 * scope, or no longer open — the booking / onboarding itself must not fail because of the lead.
 */
export async function convertLeadTx(tx: Tx, actor: Actor, leadId: string | null | undefined, link: { bookingId: string } | { mechanicId: string }): Promise<boolean> {
  if (!leadId || !hasPermission(actor, "lead.manage")) return false;
  const [row] = await tx.select({ status: leads.status, city: leads.city }).from(leads).where(eq(leads.id, leadId)).for("update");
  if (!row || !hasPermission(actor, "lead.manage", row.city) || !OPEN.includes(row.status)) return false;
  await tx
    .update(leads)
    .set({
      status: "converted",
      followUpAt: null,
      ...("bookingId" in link ? { convertedBookingId: link.bookingId } : { convertedMechanicId: link.mechanicId }),
    })
    .where(eq(leads.id, leadId));
  await writeAudit(tx, actor, { action: "lead.convert", targetTable: "leads", targetId: leadId, payload: { from: row.status, ...link } });
  return true;
}

/** The person asked to stop marketing messages. Already unsubscribed → nothing changes. */
export async function unsubscribe(actor: Actor, subscriberId: string, { now = new Date() }: Clock = {}): Promise<void> {
  if (!hasPermission(actor, "subscriber.manage")) throw new AppError("FORBIDDEN");
  await requireDb().transaction(async (tx) => {
    const [row] = await tx
      .select({ unsubscribedAt: marketingSubscribers.unsubscribedAt })
      .from(marketingSubscribers)
      .where(eq(marketingSubscribers.id, subscriberId))
      .for("update");
    if (!row) throw new AppError("NOT_FOUND");
    if (row.unsubscribedAt) return;
    await tx
      .update(marketingSubscribers)
      .set({ unsubscribedAt: now, unsubscribedBy: actor.userId })
      .where(eq(marketingSubscribers.id, subscriberId));
    await writeAudit(tx, actor, { action: "subscriber.unsubscribe", targetTable: "marketing_subscribers", targetId: subscriberId, payload: {} });
  });
}
