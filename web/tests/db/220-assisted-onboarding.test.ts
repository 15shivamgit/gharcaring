import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { adminAuditLog, files, mechanics, profiles, session, smsMessages, user } from "@/lib/db/schema";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { canReadFile } from "@/lib/data/files";
import { getApplicationForAdmin, getPartnerForAdmin } from "@/lib/data/mechanics";
import { startAssistedOnboarding } from "@/lib/services/assisted-onboarding";
import {
  removeMechanicDocument,
  reviewMechanic,
  setMechanicSkills,
  submitMechanicApplication,
  updateMechanicProfile,
  uploadMechanicDocument,
} from "@/lib/services/mechanics";
import { setAvatar } from "@/lib/services/files";
import { getAuth } from "@/lib/auth/config";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers, randomPhone } from "./helpers";

// P3-T14 (FR-D-14, 03-data-model §4): staff start an application for a technician by phone and
// fill in the wizard for them (`onBehalfOf`); the technician later logs in with their own OTP.

const db = requireDb();
const created: string[] = [];
let admin: Actor & { phone: string };
let acId: string;

function fakeWebp(size = 300, seed = 1): Uint8Array {
  const bytes = new Uint8Array(size).fill(seed);
  bytes.set([..."RIFF"].map((c) => c.charCodeAt(0)), 0);
  bytes.set([..."WEBP"].map((c) => c.charCodeAt(0)), 8);
  return bytes;
}

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

/** Starts a brand-new technician; the id is cleaned up after the file. */
async function started(fullName = "Ramesh Kumar") {
  const phone = randomPhone();
  const result = await startAssistedOnboarding(admin, { phone, fullName, verbalConsent: true });
  created.push(result.mechanicId);
  return { ...result, phone };
}

const profileOf = async (id: string) => (await db.select().from(profiles).where(eq(profiles.id, id)))[0]!;
const mechanicOf = async (id: string) => (await db.select().from(mechanics).where(eq(mechanics.id, id)))[0]!;
const auditOf = (id: string) => db.select().from(adminAuditLog).where(eq(adminAuditLog.targetId, id)).orderBy(adminAuditLog.id);

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  admin = await createTestUser("admin");
  created.push(admin.userId);
});

afterAll(async () => {
  // Technicians first: their rows point at the admin (onboarded_by).
  const admins = created.filter((id) => id === admin.userId);
  await deleteTestUsers(created.filter((id) => id !== admin.userId));
  await deleteTestUsers(admins);
  await closeDb();
});

describe("startAssistedOnboarding", () => {
  it("a new number: verified account, technician profile with verbal consent, draft application onboarded by the admin", async () => {
    const { mechanicId, editable, newAccount, phone } = await started("  Ramesh   Kumar ");
    expect({ editable, newAccount }).toEqual({ editable: true, newAccount: true });

    const [u] = await db.select().from(user).where(eq(user.id, mechanicId));
    expect(u).toMatchObject({ phoneNumber: phone, phoneNumberVerified: true });
    expect(await profileOf(mechanicId)).toMatchObject({
      role: "mechanic",
      fullName: "Ramesh Kumar",
      verbalConsentBy: admin.userId,
      consentAt: null, // they accept the privacy notice themselves at the first login
      localeChosenAt: null, // and pick their language
    });
    expect(await mechanicOf(mechanicId)).toMatchObject({ status: "draft", onboardedBy: admin.userId, languages: [] });
    const audit = await auditOf(mechanicId);
    expect(audit.map((a) => [a.action, a.adminId, a.payload])).toEqual([["mechanic.onboard", admin.userId, { newAccount: true }]]);
  });

  it("a new number needs the name and the read-out consent; nothing is created without them", async () => {
    const phone = randomPhone();
    await rejects(startAssistedOnboarding(admin, { phone, fullName: null, verbalConsent: true }), "NAME_REQUIRED");
    await rejects(startAssistedOnboarding(admin, { phone, fullName: "Ramesh Kumar", verbalConsent: false }), "CONSENT_REQUIRED");
    await rejects(startAssistedOnboarding(admin, { phone: "12345", fullName: "Ramesh Kumar", verbalConsent: true }), "VALIDATION");
    expect(await db.select().from(user).where(eq(user.phoneNumber, phone))).toHaveLength(0);
  });

  it("customer, staff and deleted numbers can't become technicians this way", async () => {
    const customer = await createTestUser("customer");
    const otherAdmin = await createTestUser("admin");
    const deleted = await createTestUser(null);
    created.push(customer.userId, otherAdmin.userId, deleted.userId);
    await db.update(profiles).set({ deletedAt: new Date() }).where(eq(profiles.id, deleted.userId));
    for (const u of [customer, otherAdmin, deleted]) {
      await rejects(startAssistedOnboarding(admin, { phone: u.phone, fullName: "Ramesh Kumar", verbalConsent: true }), "NOT_A_MECHANIC");
    }
  });

  it("an account without a role becomes a technician; a self-started draft is continued, its name kept", async () => {
    const noRole = await createTestUser(null);
    created.push(noRole.userId);
    const a = await startAssistedOnboarding(admin, { phone: noRole.phone, fullName: "Mohan Das", verbalConsent: true });
    expect(a).toEqual({ mechanicId: noRole.userId, editable: true, newAccount: false });
    expect(await profileOf(noRole.userId)).toMatchObject({ role: "mechanic", fullName: "Mohan Das", verbalConsentBy: admin.userId });
    expect(await mechanicOf(noRole.userId)).toMatchObject({ status: "draft", onboardedBy: admin.userId });

    const selfStarted = await createTestMechanic("draft");
    created.push(selfStarted.userId);
    await db.update(profiles).set({ fullName: "Suresh Paswan", consentAt: new Date() }).where(eq(profiles.id, selfStarted.userId));
    const b = await startAssistedOnboarding(admin, { phone: selfStarted.phone, fullName: "Someone Else", verbalConsent: false });
    expect(b).toEqual({ mechanicId: selfStarted.userId, editable: true, newAccount: false });
    expect(await profileOf(selfStarted.userId)).toMatchObject({ fullName: "Suresh Paswan", verbalConsentAt: null }); // their own consent stands
    expect((await mechanicOf(selfStarted.userId)).onboardedBy).toBe(admin.userId);
  });

  it("a submitted or approved application is not reopened: the partner page is shown instead, nothing changes", async () => {
    for (const status of ["pending_review", "approved", "suspended"] as const) {
      const m = await createTestMechanic(status);
      created.push(m.userId);
      expect(await startAssistedOnboarding(admin, { phone: m.phone, fullName: "Ramesh Kumar", verbalConsent: true })).toEqual({
        mechanicId: m.userId,
        editable: false,
        newAccount: false,
      });
      expect(await mechanicOf(m.userId)).toMatchObject({ status, onboardedBy: null });
      expect(await auditOf(m.userId)).toHaveLength(0);
    }
  });

  it("only staff can start one", async () => {
    const customer = await createTestUser("customer");
    const mechanic = await createTestMechanic("approved");
    created.push(customer.userId, mechanic.userId);
    for (const actor of [customer, mechanic]) {
      await rejects(startAssistedOnboarding(actor, { phone: randomPhone(), fullName: "Ramesh Kumar", verbalConsent: true }), "FORBIDDEN");
    }
  });
});

describe("the wizard on their behalf (onBehalfOf)", () => {
  it("staff fill in every step and submit; files belong to the technician; each change is audited without the values", async () => {
    const { mechanicId } = await started("Kishore Yadav");
    const forThem = { onBehalfOf: mechanicId };
    await updateMechanicProfile(admin, { experienceYears: 8, languages: ["hi", "bho"] }, forThem);
    await uploadMechanicDocument(admin, "selfie", fakeWebp(300, 1), forThem);
    await setAvatar(admin, fakeWebp(200, 2), forThem);
    await updateMechanicProfile(admin, { baseCity: "Begusarai", serviceRadiusKm: 10 }, forThem);
    await setMechanicSkills(admin, [acId], forThem);
    await updateMechanicProfile(admin, { idKind: "pan" }, forThem);
    await uploadMechanicDocument(admin, "id_front", fakeWebp(300, 3), forThem);
    await uploadMechanicDocument(admin, "certificate", fakeWebp(300, 4), forThem);
    await removeMechanicDocument(admin, "certificate", forThem);
    await updateMechanicProfile(admin, { upiId: "kishore.y@okaxis", bankAccountName: null, bankAccountNumber: null, bankIfsc: null }, forThem);

    const application = await getApplicationForAdmin(admin, mechanicId);
    expect(application).toMatchObject({ experienceYears: 8, baseCity: "Begusarai", idKind: "pan", upiId: "kishore.y@okaxis", missing: [] });
    expect(application.documents.map((d) => d.docType).sort()).toEqual(["id_front", "selfie"]);

    // The technician owns the files (and can see them later); paths use their id.
    const owned = await db.select().from(files).where(eq(files.ownerId, mechanicId));
    expect(owned.map((f) => f.kind).sort()).toEqual(["avatar", "mechanic_doc", "mechanic_doc"]);
    expect(owned.every((f) => f.path.includes(`/${mechanicId}/`))).toBe(true);
    const technician: Actor = { userId: mechanicId, role: "mechanic" };
    for (const f of owned) expect(await canReadFile(technician, f)).toBe(true);
    expect((await profileOf(mechanicId)).avatarFileId).toBe(owned.find((f) => f.kind === "avatar")!.id);

    // P6-T10: staff submitting sends "Welcome — log in with this number" (MSG91 faked).
    vi.stubEnv("MSG91_AUTH_KEY", "test-key");
    vi.stubEnv("MSG91_TEMPLATE_PARTNER_WELCOME", "tpl_welcome");
    const msg91 = vi.fn(async (..._args: unknown[]) => Response.json({ type: "success", message: "req-1" }));
    vi.stubGlobal("fetch", msg91);
    try {
      await submitMechanicApplication(admin, forThem);
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
    expect(await mechanicOf(mechanicId)).toMatchObject({ status: "pending_review", submittedAt: expect.any(Date) });
    const [welcome] = await db.select().from(smsMessages).where(eq(smsMessages.userId, mechanicId));
    expect(welcome).toMatchObject({ template: "partner_welcome", bookingId: null, status: "sent", providerRef: "req-1" });
    const sent = JSON.parse((msg91.mock.calls[0]![1] as RequestInit).body as string);
    expect(sent).toMatchObject({ template_id: "tpl_welcome", recipients: [{ mobiles: (await profileOf(mechanicId)).phone.slice(1), link: expect.stringMatching(/\/(en|hi)\/partner$/) }] });

    const audit = await auditOf(mechanicId);
    expect(audit.every((a) => a.adminId === admin.userId)).toBe(true);
    expect(audit.map((a) => a.action)).toEqual([
      "mechanic.onboard",
      ...Array(10).fill("mechanic.assisted_edit"),
      "mechanic.assisted_submit",
    ]);
    expect(audit.map((a) => a.payload)).toContainEqual({ step: "documents", docType: "certificate", removed: true });
    expect(audit.map((a) => a.payload)).toContainEqual({ step: "profile", fields: ["upiId", "bankAccountName", "bankAccountNumber", "bankIfsc"] });
    expect(JSON.stringify(audit.map((a) => a.payload))).not.toContain("kishore.y@okaxis");

    // Approve in the same visit; the detail page names who onboarded them.
    await reviewMechanic(admin, mechanicId, { approve: true });
    expect((await mechanicOf(mechanicId)).status).toBe("approved");
    expect((await getPartnerForAdmin(admin, mechanicId)).onboardedByName).toBe(admin.phone);
  });

  it("the same rules as the technician's own: frozen after submit; staff only; a known id", async () => {
    const { mechanicId } = await started();
    await db.update(mechanics).set({ status: "pending_review" }).where(eq(mechanics.id, mechanicId));
    const forThem = { onBehalfOf: mechanicId };
    await rejects(updateMechanicProfile(admin, { experienceYears: 3 }, forThem), "NOT_ALLOWED");
    await rejects(setMechanicSkills(admin, [acId], forThem), "NOT_ALLOWED");
    await rejects(uploadMechanicDocument(admin, "selfie", fakeWebp(), forThem), "NOT_ALLOWED");
    await rejects(setAvatar(admin, fakeWebp(), forThem), "NOT_ALLOWED");
    await rejects(submitMechanicApplication(admin, forThem), "INVALID_TRANSITION");

    // A technician can't act for another one; a customer can't either.
    const other = await createTestMechanic("draft");
    const customer = await createTestUser("customer");
    created.push(other.userId, customer.userId);
    const draft = await started();
    for (const actor of [other, customer]) {
      await rejects(updateMechanicProfile(actor, { experienceYears: 3 }, { onBehalfOf: draft.mechanicId }), "FORBIDDEN");
      await rejects(setAvatar(actor, fakeWebp(), { onBehalfOf: draft.mechanicId }), "FORBIDDEN");
      await rejects(submitMechanicApplication(actor, { onBehalfOf: draft.mechanicId }), "FORBIDDEN");
    }
    await rejects(updateMechanicProfile(admin, { experienceYears: 3 }, { onBehalfOf: "not-a-uuid" }), "NOT_FOUND");
    await rejects(updateMechanicProfile(admin, { experienceYears: 3 }, { onBehalfOf: customer.userId }), "NOT_FOUND");
    await rejects(setAvatar(admin, fakeWebp(), { onBehalfOf: customer.userId }), "NOT_FOUND");

    // The technician's own edits are not audit rows.
    const before = (await auditOf(other.userId)).length;
    await updateMechanicProfile(other, { experienceYears: 2 });
    expect(await auditOf(other.userId)).toHaveLength(before);
  });
});

describe("afterwards", () => {
  it("the technician logs in with their own phone OTP into the same account", async () => {
    const { mechanicId, phone } = await started();
    const auth = getAuth();
    await auth.api.sendPhoneNumberOTP({ body: { phoneNumber: phone } });
    const result = await auth.api.verifyPhoneNumber({ body: { phoneNumber: phone, code: "123456" } });
    expect(result?.status).toBe(true);
    expect(await db.select().from(user).where(eq(user.phoneNumber, phone))).toHaveLength(1);
    expect((await db.select().from(session).where(eq(session.userId, mechanicId))).length).toBe(1);
    expect((await profileOf(mechanicId)).role).toBe("mechanic");
  });
});
