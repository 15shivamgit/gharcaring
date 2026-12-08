import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, desc, eq, inArray, like } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { adminAuditLog, bookings, leads, marketingSubscribers, rateLimit } from "@/lib/db/schema";
import type { Actor } from "@/lib/auth/actor";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import {
  countLeadsNeedingAttention,
  getLeadForAdmin,
  leadPrefill,
  listLeadAssignees,
  listLeadsForAdmin,
  listSubscribersForAdmin,
  listSubscribersForExport,
} from "@/lib/data/admin-leads";
import {
  addLeadNote,
  assignLead,
  LEAD_IP_LIMIT,
  LEAD_PHONE_LIMIT,
  setLeadFollowUp,
  setLeadStatus,
  submitLead,
  unsubscribe,
} from "@/lib/services/leads";
import { revealLeadPhone } from "@/lib/services/pii";
import { adminCreateBooking } from "@/lib/services/assisted-booking";
import { startAssistedOnboarding } from "@/lib/services/assisted-onboarding";
import { exportSubscribers } from "@/lib/export/subscribers";
import { dateToIstLocal } from "@/lib/validation/lead";
import { AppError, type ErrorCode } from "@/lib/errors";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestStaff, createTestUser, deleteTestUsers, deleteUserByPhone, randomPhone } from "./helpers";

// AC-T23 (09 §6.7b): public lead intake (validation, honeypot, rate limit, marketing opt-in), the
// staff list / detail with city scope, assign, status, follow-up, notes, the logged "Show number",
// converting to a booking or a partner, and subscribers (unsubscribe, export).

const db = requireDb();
const users: string[] = [];
const phones: string[] = [];
/** A run-unique word in the test leads' names, so lists only see them. */
const marker = `Lead${Math.floor(Math.random() * 1e6)}`;
const ipBase = `test-${marker}`;
let ipSeq = 0;
const ip = () => `${ipBase}-${++ipSeq}`;

let acId: string;
let owner: Actor;
let opsBegusarai: Actor;
let opsPatna: Actor;
let finance: Actor;
let editor: Actor;

async function rejects(work: Promise<unknown>, code: ErrorCode, message?: string) {
  const error = await work.catch((e: unknown) => e);
  expect(error, `expected ${code}`).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  if (message) expect((error as AppError).message).toBe(message);
}

const lastAudit = async (adminId: string, action: string) =>
  (await db.select().from(adminAuditLog).where(and(eq(adminAuditLog.adminId, adminId), eq(adminAuditLog.action, action))).orderBy(desc(adminAuditLog.id)).limit(1))[0];

function phone() {
  const p = randomPhone();
  phones.push(p);
  return p;
}

/** Sends a public form and returns the stored lead. */
async function lead(input: Record<string, unknown>, now = new Date()) {
  const p = (input.phone as string | undefined) ?? phone();
  await submitLead({ form: "callback", source: "service_page", city: "begusarai", ...input, phone: p, name: `${(input.name as string | undefined) ?? "Ravi"} ${marker}` }, { ip: ip(), now });
  const [row] = await db.select().from(leads).where(eq(leads.phone, p)).orderBy(desc(leads.id)).limit(1);
  return row!;
}

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  owner = await createTestUser("admin");
  opsBegusarai = await createTestStaff("ops_agent", ["Begusarai"]);
  opsPatna = await createTestStaff("ops_agent", ["Patna"]);
  finance = await createTestStaff("finance");
  editor = await createTestStaff("content_editor");
  users.push(...[owner, opsBegusarai, opsPatna, finance, editor].map((u) => u.userId));
});

afterAll(async () => {
  await db.delete(leads).where(like(leads.name, `%${marker}%`));
  if (phones.length) await db.delete(marketingSubscribers).where(inArray(marketingSubscribers.phone, phones));
  await db.delete(rateLimit).where(like(rateLimit.key, `lead:ip:${ipBase}%`));
  if (phones.length) await db.delete(rateLimit).where(inArray(rateLimit.key, phones.map((p) => `lead:phone:${p}`)));
  for (const p of phones) await deleteUserByPhone(p);
  await deleteTestUsers(users);
  await closeDb();
});

describe("public intake", () => {
  it("a call-back is stored with its service, city and UTM; the opt-in makes a subscriber", async () => {
    const p = phone();
    const row = await lead({ phone: p, service: "ac-repair", message: "Not cooling", marketing: true, utm: { utm_source: "fb" } });
    expect(row).toMatchObject({ type: "callback", source: "service_page", status: "new", serviceId: acId, city: "Begusarai", message: "Not cooling", utm: { utm_source: "fb" }, assigneeId: null });
    const [sub] = await db.select().from(marketingSubscribers).where(eq(marketingSubscribers.phone, p));
    expect(sub).toMatchObject({ channels: ["whatsapp", "sms"], source: "service_page", unsubscribedAt: null });

    // Opting in again (after an unsubscribe) re-subscribes the same row.
    await unsubscribe(owner, sub!.id);
    await lead({ phone: p, form: "contact", source: "contact_page", message: "Please call me back soon", marketing: true });
    const again = await db.select().from(marketingSubscribers).where(eq(marketingSubscribers.phone, p));
    expect(again).toHaveLength(1);
    expect(again[0]).toMatchObject({ id: sub!.id, source: "contact_page", unsubscribedAt: null, unsubscribedBy: null });
  });

  it("contact / bulk / partner types; 'other' city; no opt-in → no subscriber", async () => {
    const bulk = await lead({ form: "contact", source: "contact_page", topic: "bulk", message: "AMC for 12 ACs in our office", email: "office@example.in" });
    expect(bulk).toMatchObject({ type: "bulk_amc", email: "office@example.in", serviceId: null });
    const partner = await lead({ form: "partner", source: "partner_page", city: "other", name: "Raju" });
    expect(partner).toMatchObject({ type: "partner_enquiry", city: null });
    expect(await db.select().from(marketingSubscribers).where(eq(marketingSubscribers.phone, partner.phone))).toHaveLength(0);
  });

  it("validation names the field; a filled honeypot stores nothing", async () => {
    await rejects(submitLead({ form: "callback", source: "service_page", name: "R", phone: phone(), city: "begusarai" }, { ip: ip() }), "VALIDATION", "name");
    const p = phone();
    expect(await submitLead({ form: "callback", source: "service_page", name: `Bot ${marker}`, phone: p, city: "begusarai", website: "spam" }, { ip: ip() })).toEqual({ stored: false });
    expect(await db.select().from(leads).where(eq(leads.phone, p))).toHaveLength(0);
  });

  it(`at most ${LEAD_IP_LIMIT} per hour per IP and ${LEAD_PHONE_LIMIT} per day per phone`, async () => {
    const now = new Date("2033-05-01T05:00:00Z");
    const shared = ip();
    const form = { form: "callback", source: "service_page", name: `Many ${marker}`, city: "patna" };
    for (let i = 0; i < LEAD_IP_LIMIT; i++) await submitLead({ ...form, phone: phone() }, { ip: shared, now });
    await rejects(submitLead({ ...form, phone: phone() }, { ip: shared, now }), "RATE_LIMITED");
    // An hour later the IP may send again.
    await submitLead({ ...form, phone: phone() }, { ip: shared, now: new Date(now.getTime() + 61 * 60_000) });

    const p = phone();
    for (let i = 0; i < LEAD_PHONE_LIMIT; i++) await submitLead({ ...form, phone: p }, { ip: ip(), now });
    await rejects(submitLead({ ...form, phone: p }, { ip: ip(), now }), "RATE_LIMITED");
  });
});

describe("staff", () => {
  it("list: search, filters, sorts, city scope; FORBIDDEN without lead.view", async () => {
    const ravi = await lead({ name: "Ravi", form: "contact", source: "contact_page", message: "Want to know your fees" });
    const sita = await lead({ name: "Sita", city: "patna" });
    const noCity = await lead({ name: "Mohan", city: "other" });

    const all = await listLeadsForAdmin(owner, { q: marker, type: "contact" });
    expect(all.items.map((r) => r.id)).toContain(ravi.id);
    expect(all.items.every((r) => r.type === "contact")).toBe(true);
    expect((await listLeadsForAdmin(owner, { q: ravi.phone.slice(-4) })).items.map((r) => r.id)).toContain(ravi.id);
    expect((await listLeadsForAdmin(owner, { q: ravi.phone })).items.map((r) => r.id)).toEqual([ravi.id]);
    expect((await listLeadsForAdmin(owner, { q: "%" })).total).toBe(0);

    // Begusarai staff: Begusarai and no-city leads; not Patna.
    const begusarai = (await listLeadsForAdmin(opsBegusarai, { q: marker, pageSize: 100 })).items.map((r) => r.id);
    expect(begusarai).toEqual(expect.arrayContaining([ravi.id, noCity.id]));
    expect(begusarai).not.toContain(sita.id);
    await rejects(getLeadForAdmin(opsBegusarai, sita.id), "NOT_FOUND");
    await rejects(listLeadsForAdmin(finance, {}), "FORBIDDEN");
    await rejects(listLeadsForAdmin(editor, {}), "FORBIDDEN");
    expect(await countLeadsNeedingAttention(finance)).toBe(0);

    // Status and assignee filters; paging.
    expect((await listLeadsForAdmin(owner, { q: marker, status: "open", pageSize: 1, page: 2 })).items).toHaveLength(1);
    expect((await listLeadsForAdmin(owner, { q: marker, assignee: "none", pageSize: 100 })).items.map((r) => r.id)).toContain(sita.id);
    expect((await listLeadsForAdmin(owner, { q: marker, status: "converted" })).total).toBe(0);
  });

  it("assign, mark contacted, follow-up (needs attention when due), close and reopen — all audited", async () => {
    const now = new Date();
    const l = await lead({ name: "Gita" });
    // Who can take a Begusarai lead: lead.view roles in Begusarai (not the Patna agent or finance).
    const options = (await listLeadAssignees(owner, "Begusarai")).map((o) => o.id);
    expect(options).toEqual(expect.arrayContaining([owner.userId, opsBegusarai.userId]));
    expect(options).not.toContain(opsPatna.userId);
    expect(options).not.toContain(finance.userId);
    expect((await listLeadAssignees(owner, null)).map((o) => o.id)).toContain(opsPatna.userId);
    await rejects(listLeadAssignees(finance, null), "FORBIDDEN");

    await rejects(assignLead(owner, l.id, opsPatna.userId), "VALIDATION", "assignee");
    await rejects(assignLead(owner, l.id, finance.userId), "VALIDATION", "assignee");
    await assignLead(owner, l.id, opsBegusarai.userId);
    await assignLead(owner, l.id, opsBegusarai.userId); // same again: no second audit row
    expect((await lastAudit(owner.userId, "lead.assign"))?.payload).toEqual({ from: null, to: opsBegusarai.userId });
    expect((await listLeadsForAdmin(opsBegusarai, { q: marker, assignee: "me" })).items.map((r) => r.id)).toEqual([l.id]);
    expect((await listLeadsForAdmin(owner, { q: marker, assignee: opsBegusarai.userId })).items.map((r) => r.id)).toEqual([l.id]);

    // New → needs attention; contacted → not any more.
    expect((await listLeadsForAdmin(owner, { q: marker, due: true, pageSize: 100 }, now)).items.map((r) => r.id)).toContain(l.id);
    const before = await countLeadsNeedingAttention(owner, now);
    await setLeadStatus(opsBegusarai, l.id, "contacted");
    expect(await countLeadsNeedingAttention(owner, now)).toBe(before - 1);
    await rejects(setLeadStatus(opsPatna, l.id, "contacted"), "NOT_FOUND");
    await rejects(setLeadStatus(finance, l.id, "contacted"), "FORBIDDEN");
    await rejects(setLeadStatus(owner, l.id, "converted"), "VALIDATION", "status");

    // A follow-up in 2 hours: due once that time has passed.
    await rejects(setLeadFollowUp(opsBegusarai, l.id, dateToIstLocal(new Date(now.getTime() - 60_000)), { now }), "VALIDATION", "followUp");
    const at = new Date(Math.ceil((now.getTime() + 2 * 3_600_000) / 60_000) * 60_000);
    await setLeadFollowUp(opsBegusarai, l.id, dateToIstLocal(at), { now });
    expect(await getLeadForAdmin(owner, l.id)).toMatchObject({ status: "follow_up", followUpAt: at, assigneeName: null });
    expect((await lastAudit(opsBegusarai.userId, "lead.follow_up"))?.payload).toEqual({ from: "contacted", at: at.toISOString() });
    const due = (when: Date) => listLeadsForAdmin(owner, { q: marker, due: true, pageSize: 100 }, when).then((r) => r.items.map((x) => x.id));
    expect(await due(now)).not.toContain(l.id);
    expect(await due(new Date(at.getTime() + 60_000))).toContain(l.id);
    const sorted = await listLeadsForAdmin(owner, { q: marker, sort: "follow_up", pageSize: 100 });
    expect(sorted.items[0]?.id).toBe(l.id); // the only one with a follow-up comes first

    // Close needs a reason (5+); closed leads can't get a follow-up; reopen → contacted.
    await rejects(setLeadStatus(owner, l.id, "closed", "no"), "VALIDATION", "reason");
    await setLeadStatus(owner, l.id, "closed", "Bought a new AC instead");
    expect(await getLeadForAdmin(owner, l.id)).toMatchObject({ status: "closed", closedReason: "Bought a new AC instead", followUpAt: null });
    expect((await lastAudit(owner.userId, "lead.status"))?.payload).toEqual({ from: "follow_up", to: "closed", reason: "Bought a new AC instead" });
    await setLeadStatus(owner, l.id, "closed", "Again, same thing"); // no change
    await rejects(setLeadFollowUp(owner, l.id, dateToIstLocal(at), { now }), "INVALID_TRANSITION");
    await setLeadStatus(owner, l.id, "contacted");
    expect(await getLeadForAdmin(owner, l.id)).toMatchObject({ status: "contacted", closedReason: null });
  });

  it("notes (newest first, with author) and the logged Show number", async () => {
    const l = await lead({ name: "Hari" });
    await rejects(addLeadNote(opsBegusarai, l.id, "   "), "VALIDATION", "note");
    await addLeadNote(opsBegusarai, l.id, "Called, no answer");
    await addLeadNote(owner, l.id, "Called again, will visit");
    const detail = await getLeadForAdmin(opsBegusarai, l.id);
    expect(detail.notes.map((n) => n.body)).toEqual(["Called again, will visit", "Called, no answer"]);
    expect((await lastAudit(opsBegusarai.userId, "lead.note"))?.payload).toEqual({ length: 17 });
    expect(detail.service).toBeNull();

    expect(await revealLeadPhone(opsBegusarai, l.id)).toBe(l.phone);
    expect(await lastAudit(opsBegusarai.userId, "pii.reveal")).toMatchObject({ targetTable: "leads", targetId: l.id, payload: { field: "phone", via: "lead" } });
    await rejects(revealLeadPhone(opsPatna, l.id), "NOT_FOUND");
  });

  it("convert to a phone booking: prefill, then the booking marks the lead converted in its transaction", async () => {
    const l = await lead({ name: "Kamla", service: "ac-repair", message: "Water leaking from AC" });
    expect(await leadPrefill(owner, l.id)).toEqual({ leadId: l.id, phone: l.phone.slice(3), name: `Kamla ${marker}`, serviceId: acId, message: "Water leaking from AC", city: "Begusarai" });
    expect(await leadPrefill(finance, l.id)).toBeUndefined();
    expect(await leadPrefill(opsPatna, l.id)).toBeUndefined();
    expect(await leadPrefill(owner, "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b")).toBeUndefined();

    const now = new Date("2033-06-01T03:00:00Z");
    const booking = await adminCreateBooking(
      owner,
      {
        phone: l.phone,
        fullName: `Kamla ${marker}`,
        verbalConsent: true,
        newAddress: { label: "Home", line1: "Ward 9, Station Road", area: "Ulao", city: "Begusarai", pincode: "851134" },
        source: "phone",
        categoryId: acId,
        scheduledDate: "2033-06-02",
        timeSlot: "15_18",
        issueTags: [],
        issueNote: "Water leaking from AC",
        leadId: l.id,
      },
      { now },
    );
    const detail = await getLeadForAdmin(owner, l.id);
    const [b] = await db.select({ code: bookings.code }).from(bookings).where(eq(bookings.id, booking.id));
    expect(detail).toMatchObject({ status: "converted", convertedBookingId: booking.id, bookingCode: b!.code, followUpAt: null });
    expect((await lastAudit(owner.userId, "lead.convert"))?.payload).toEqual({ from: "new", bookingId: booking.id });
    expect(await leadPrefill(owner, l.id)).toBeUndefined();
    await rejects(setLeadStatus(owner, l.id, "contacted"), "INVALID_TRANSITION");
    await rejects(setLeadStatus(owner, l.id, "closed", "Changed mind later"), "INVALID_TRANSITION");
  });

  it("convert to partner onboarding; a lead out of scope or closed is left as it is", async () => {
    const l = await lead({ name: "Suresh", form: "partner", source: "partner_page" });
    const started = await startAssistedOnboarding(owner, { phone: l.phone, fullName: `Suresh ${marker}`, verbalConsent: true, leadId: l.id });
    users.push(started.mechanicId);
    expect(await getLeadForAdmin(owner, l.id)).toMatchObject({ status: "converted", convertedMechanicId: started.mechanicId });

    // A Patna lead, onboarded by Begusarai-only staff… they can't convert it (the onboarding still works).
    const field = await createTestStaff("field_agent", ["Begusarai"]);
    users.push(field.userId);
    const patna = await lead({ name: "Vinod", form: "partner", source: "partner_page", city: "patna" });
    const other = await startAssistedOnboarding(field, { phone: patna.phone, fullName: `Vinod ${marker}`, verbalConsent: true, leadId: patna.id });
    users.push(other.mechanicId);
    expect((await getLeadForAdmin(owner, patna.id)).status).toBe("new");

    // A closed lead isn't converted.
    const closed = await lead({ name: "Mahesh", form: "partner", source: "partner_page" });
    await setLeadStatus(owner, closed.id, "closed", "Not a technician");
    const third = await startAssistedOnboarding(owner, { phone: closed.phone, fullName: `Mahesh ${marker}`, verbalConsent: true, leadId: closed.id });
    users.push(third.mechanicId);
    expect((await getLeadForAdmin(owner, closed.id)).status).toBe("closed");
  });
});

describe("subscribers", () => {
  it("list with filters, unsubscribe (audited, once) and export (audited)", async () => {
    const a = await lead({ name: "Opt", marketing: true });
    const [sub] = await db.select().from(marketingSubscribers).where(eq(marketingSubscribers.phone, a.phone));
    const ids = async (filters: Parameters<typeof listSubscribersForAdmin>[1]) => (await listSubscribersForAdmin(owner, { ...filters, pageSize: 100 })).items.map((r) => r.id);

    expect(await ids({ q: a.phone.slice(-6) })).toEqual([sub!.id]);
    expect(await ids({ q: a.phone.slice(-6), channel: "whatsapp", status: "subscribed" })).toEqual([sub!.id]);
    expect(await ids({ q: a.phone.slice(-6), channel: "email" })).toEqual([]);
    expect(await ids({ q: "x" })).toEqual([]);
    expect(await ids({ q: "@nowhere-at-all.invalid" })).toEqual([]);
    await rejects(listSubscribersForAdmin(opsBegusarai, {}), "FORBIDDEN");
    await rejects(unsubscribe(opsBegusarai, sub!.id), "FORBIDDEN");
    await rejects(unsubscribe(owner, "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"), "NOT_FOUND");

    await unsubscribe(owner, sub!.id);
    await unsubscribe(owner, sub!.id); // already: nothing changes
    expect(await ids({ q: a.phone.slice(-6), status: "unsubscribed" })).toEqual([sub!.id]);
    expect(await ids({ q: a.phone.slice(-6), status: "subscribed" })).toEqual([]);
    const audits = await db.select().from(adminAuditLog).where(and(eq(adminAuditLog.action, "subscriber.unsubscribe"), eq(adminAuditLog.targetId, sub!.id)));
    expect(audits).toHaveLength(1);

    const rows = await listSubscribersForExport(owner, { q: a.phone.slice(-6) }, 10);
    expect(rows.map((r) => r.id)).toEqual([sub!.id]);
    await rejects(listSubscribersForExport(opsBegusarai, {}, 10), "FORBIDDEN");
    const file = await exportSubscribers(owner, { q: a.phone.slice(-6) });
    expect(file.csv).toContain(`${a.phone.slice(3)},,whatsapp sms,service_page,`);
    expect((await lastAudit(owner.userId, "subscriber.export"))?.payload).toMatchObject({ rows: 1, capped: false });
  });
});
