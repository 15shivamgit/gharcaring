import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { mechanics, profiles } from "@/lib/db/schema";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getPartnerForAdmin, listPartnersForAdmin } from "@/lib/data/mechanics";
import { listAuditForTarget } from "@/lib/data/audit";
import { getAdminDashboard } from "@/lib/data/admin-dashboard";
import { listBookingsForAdmin } from "@/lib/data/bookings";
import { reviewMechanic, setMechanicSkills, setMechanicStatus, submitMechanicApplication, updateMechanicProfile, uploadMechanicDocument } from "@/lib/services/mechanics";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import type { MechanicStatus } from "@/lib/db/schema/enums";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P3-T05: the staff partners table (tabs, counts, search, queue order), partner detail and its
// audit history; submitting stamps submitted_at.

const db = requireDb();
const created: string[] = [];
let admin: Actor & { phone: string };
let customer: Actor;
let acId: string;
// Unique per run, so searches only see this file's partners.
const tag = `Zq${Math.random().toString(36).slice(2, 8)}`;

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function partner(status: MechanicStatus, name: string, submittedAt: Date | null = null) {
  const m = await createTestMechanic(status, [acId]);
  created.push(m.userId);
  await db.update(profiles).set({ fullName: `${tag} ${name}` }).where(eq(profiles.id, m.userId));
  await db.update(mechanics).set({ submittedAt, baseCity: "Begusarai" }).where(eq(mechanics.id, m.userId));
  return m;
}

function fakeWebp(): Uint8Array {
  const bytes = new Uint8Array(300).fill(7);
  bytes.set([..."RIFF"].map((c) => c.charCodeAt(0)), 0);
  bytes.set([..."WEBP"].map((c) => c.charCodeAt(0)), 8);
  return bytes;
}

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  admin = await createTestUser("admin");
  customer = await createTestUser("customer");
  created.push(admin.userId, customer.userId);
  await db.update(profiles).set({ fullName: "Asha Admin" }).where(eq(profiles.id, admin.userId));
});

afterAll(async () => {
  await deleteTestUsers(created);
  await closeDb();
});

describe("listPartnersForAdmin", () => {
  it("is staff only", async () => {
    await rejects(listPartnersForAdmin(customer, { status: "approved" }), "FORBIDDEN");
  });

  it("lists one status per tab; applications oldest submission first; counts every tab", async () => {
    const before = await listPartnersForAdmin(admin, { status: "pending_review" });
    const newer = await partner("pending_review", "Newer", new Date("2026-12-04T10:00:00Z"));
    const older = await partner("pending_review", "Older", new Date("2026-12-01T10:00:00Z"));
    const approved = await partner("approved", "Approved");
    await partner("draft", "Draft");

    const queue = await listPartnersForAdmin(admin, { status: "pending_review", q: tag });
    expect(queue.items.map((r) => r.id)).toEqual([older.userId, newer.userId]);
    expect(queue.total).toBe(2);
    expect(queue.items[0]!.skills.map((s) => s.slug)).toEqual(["ac-repair"]);
    expect(queue.counts.pending_review).toBe(before.counts.pending_review + 2);
    expect(queue.counts.approved).toBe(before.counts.approved + 1);
    expect(Object.keys(queue.counts).sort()).toEqual(["approved", "pending_review", "rejected", "suspended"]); // drafts are not a tab

    const approvedTab = await listPartnersForAdmin(admin, { status: "approved", q: tag });
    expect(approvedTab.items.map((r) => r.id)).toEqual([approved.userId]);
  });

  it("searches by name (case-insensitive, LIKE characters literal) and by the last 4+ mobile digits", async () => {
    const m = await partner("suspended", "Suresh_Paswan");
    expect((await listPartnersForAdmin(admin, { status: "suspended", q: `${tag.toLowerCase()} suresh_` })).items.map((r) => r.id)).toEqual([m.userId]);
    expect((await listPartnersForAdmin(admin, { status: "suspended", q: `${tag} Suresh%` })).total).toBe(0);
    const mine = await listPartnersForAdmin(admin, { status: "suspended", q: m.phone.slice(-6) });
    expect(mine.items.map((r) => r.id)).toContain(m.userId);
    expect((await listPartnersForAdmin(admin, { status: "suspended", q: m.phone })).items.map((r) => r.id)).toEqual([m.userId]); // +91…
    expect((await listPartnersForAdmin(admin, { status: "approved", q: m.phone.slice(-10) })).total).toBe(0); // other tab
  });

  it("pages", async () => {
    const page2 = await listPartnersForAdmin(admin, { status: "pending_review", q: tag, page: 2, pageSize: 1 });
    expect(page2.items).toHaveLength(1);
    expect(page2.total).toBe(2);
    expect(page2.page).toBe(2);
  });
});

describe("submit → review → detail and audit", () => {
  it("stamps submitted_at, then shows documents, the reviewer and every staff action", async () => {
    const m = await partner("draft", "Applicant");
    await updateMechanicProfile(m, { fullName: `${tag} Applicant`, experienceYears: 4, baseCity: "Begusarai", languages: ["hi"], idKind: "voter_id" });
    await setMechanicSkills(m, [acId]);
    for (const t of ["id_front", "id_back", "selfie"] as const) await uploadMechanicDocument(m, t, fakeWebp());

    const t0 = Date.now();
    await submitMechanicApplication(m);
    const submitted = (await db.select({ at: mechanics.submittedAt }).from(mechanics).where(eq(mechanics.id, m.userId)))[0]!.at;
    expect(submitted!.getTime()).toBeGreaterThanOrEqual(t0 - 1000);
    expect((await getAdminDashboard(admin)).partnerApplications).toBeGreaterThanOrEqual(1);

    let detail = await getPartnerForAdmin(admin, m.userId);
    expect(detail.status).toBe("pending_review");
    expect(detail.documents.map((d) => d.docType)).toEqual(["id_front", "id_back", "selfie"]);
    expect(detail.reviewerName).toBeNull();
    expect(await listAuditForTarget(admin, "mechanics", m.userId)).toEqual([]);

    await reviewMechanic(admin, m.userId, { approve: false, reason: "ID photo is blurred", rejectDocs: ["id_front"] });
    await uploadMechanicDocument(m, "id_front", fakeWebp()); // the technician takes it again and resubmits
    await submitMechanicApplication(m);
    await reviewMechanic(admin, m.userId, { approve: true });
    await setMechanicStatus(admin, m.userId, "suspended", "Customer complaints");
    await setMechanicStatus(admin, m.userId, "approved", null);

    detail = await getPartnerForAdmin(admin, m.userId);
    expect(detail.status).toBe("approved");
    expect(detail.reviewerName).toBe("Asha Admin");
    expect(detail.documents.every((d) => d.status === "accepted")).toBe(true);

    const audit = await listAuditForTarget(admin, "mechanics", m.userId);
    expect(audit.map((e) => e.action)).toEqual(["mechanic.reinstate", "mechanic.suspend", "mechanic.approve", "mechanic.reject"]);
    expect(audit.every((e) => e.adminName === "Asha Admin")).toBe(true);
    expect(audit[1]!.payload).toMatchObject({ from: "approved", reason: "Customer complaints" });
    expect(audit[3]!.payload).toMatchObject({ reason: "ID photo is blurred", rejectDocs: ["id_front"] });

    const jobs = await listBookingsForAdmin(admin, { mechanicId: m.userId });
    expect(jobs.total).toBe(0);
  });

  it("detail and audit are staff only; unknown ids are NOT_FOUND", async () => {
    const m = await partner("approved", "Private");
    await rejects(getPartnerForAdmin(customer, m.userId), "FORBIDDEN");
    await rejects(getPartnerForAdmin(m, m.userId), "FORBIDDEN");
    await rejects(listAuditForTarget(m, "mechanics", m.userId), "FORBIDDEN");
    await rejects(getPartnerForAdmin(admin, "not-a-uuid"), "NOT_FOUND");
    await rejects(getPartnerForAdmin(admin, "01900000-0000-7000-8000-000000000000"), "NOT_FOUND");
  });
});
