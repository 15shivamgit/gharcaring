import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { adminAuditLog, files, mechanicDocuments, mechanicSkills, mechanics, profiles } from "@/lib/db/schema";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { canReadFile, getFileForRead } from "@/lib/data/files";
import { getOwnApplication, listMechanicDocuments } from "@/lib/data/mechanics";
import {
  removeMechanicDocument,
  reviewMechanic,
  setMechanicSkills,
  setMechanicStatus,
  submitMechanicApplication,
  updateMechanicProfile,
  uploadMechanicDocument,
} from "@/lib/services/mechanics";
import { absolutePath } from "@/lib/files/storage";
import { MECHANIC_DOC_MAX_BYTES } from "@/lib/files/limits";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P3-T01/T03: technician onboarding — own application edits (allow-list), documents, submit,
// staff review and suspend/reinstate with audit.

const db = requireDb();
const created: string[] = [];
let admin: Actor;
let customer: Actor;
let acId: string;
let fridgeId: string;

function fakeWebp(size = 300, seed = 1): Uint8Array {
  const bytes = new Uint8Array(size).fill(seed);
  bytes.set([..."RIFF"].map((c) => c.charCodeAt(0)), 0);
  bytes.set([..."WEBP"].map((c) => c.charCodeAt(0)), 8);
  return bytes;
}

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function newMechanic(): Promise<Actor> {
  const m = await createTestMechanic("draft");
  created.push(m.userId);
  await db.update(mechanics).set({ languages: [] }).where(eq(mechanics.id, m.userId)); // as setRole leaves it
  return m;
}

const mechanicRow = async (id: string) => (await db.select().from(mechanics).where(eq(mechanics.id, id)))[0]!;
const docsOf = (id: string) => db.select().from(mechanicDocuments).where(eq(mechanicDocuments.mechanicId, id)).orderBy(mechanicDocuments.docType);
const auditOf = (id: string) => db.select().from(adminAuditLog).where(eq(adminAuditLog.targetId, id)).orderBy(adminAuditLog.id);

/** Fills in everything an application needs (voter ID: front + back + selfie). */
async function completeApplication(m: Actor) {
  await updateMechanicProfile(m, { fullName: "Suresh Paswan", experienceYears: 6, baseCity: "Begusarai", languages: ["hi", "mai"], idKind: "voter_id" });
  await setMechanicSkills(m, [acId]);
  for (const t of ["id_front", "id_back", "selfie"] as const) await uploadMechanicDocument(m, t, fakeWebp());
}

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  fridgeId = (await getActiveCategoryBySlug("fridge-repair"))!.id;
  admin = await createTestUser("admin");
  customer = await createTestUser("customer");
  created.push(admin.userId, customer.userId);
});

afterAll(async () => {
  await deleteTestUsers(created);
  await closeDb();
});

describe("own profile (allow-list)", () => {
  it("saves one step at a time; absent keys are left alone", async () => {
    const m = await newMechanic();
    await updateMechanicProfile(m, { fullName: "  Suresh   Paswan ", experienceYears: 6, languages: ["hi", "mai", "hi"] });
    await updateMechanicProfile(m, { baseCity: "Begusarai", serviceRadiusKm: 12 });
    const row = await mechanicRow(m.userId);
    expect(row).toMatchObject({ experienceYears: 6, languages: ["hi", "mai"], baseCity: "Begusarai", serviceRadiusKm: 12, status: "draft" });
    expect((await db.select().from(profiles).where(eq(profiles.id, m.userId)))[0]!.fullName).toBe("Suresh Paswan");
  });

  it("status, ratings, employment type, store, online and review fields are refused", async () => {
    const m = await newMechanic();
    for (const bad of [
      { status: "approved" },
      { ratingAvg: 5 },
      { ratingCount: 100 },
      { jobsCompleted: 50 },
      { employmentType: "in_house" },
      { storeId: "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b" },
      { isOnline: true },
      { reviewedBy: m.userId },
      { rejectionReason: null },
    ]) {
      await rejects(updateMechanicProfile(m, { experienceYears: 3, ...bad }), "VALIDATION");
    }
    expect(await mechanicRow(m.userId)).toMatchObject({ status: "draft", ratingAvg: 0, employmentType: "partner", isOnline: false, experienceYears: null });
  });

  it("payout: valid UPI and IFSC; bank number keeps only the last 4; bank fields go together", async () => {
    const m = await newMechanic();
    await updateMechanicProfile(m, { upiId: "suresh.p@okaxis", bankAccountName: "Suresh Paswan", bankAccountNumber: "1234 5678 9012", bankIfsc: "sbin0001234" });
    expect(await mechanicRow(m.userId)).toMatchObject({ upiId: "suresh.p@okaxis", bankAccountName: "Suresh Paswan", bankAccountNumberLast4: "9012", bankIfsc: "SBIN0001234" });
    await rejects(updateMechanicProfile(m, { upiId: "not-a-upi" }), "VALIDATION");
    await rejects(updateMechanicProfile(m, { bankAccountName: "X Y", bankAccountNumber: "123456789012", bankIfsc: "SBIN1234567" }), "VALIDATION");
    await rejects(updateMechanicProfile(m, { bankAccountNumber: "123456789012" }), "VALIDATION"); // name + IFSC missing
    await updateMechanicProfile(m, { upiId: "", bankAccountName: null, bankAccountNumber: null, bankIfsc: null });
    expect(await mechanicRow(m.userId)).toMatchObject({ upiId: null, bankAccountName: null, bankAccountNumberLast4: null, bankIfsc: null });
  });

  it("base city must be a live service area; customers and staff can't use these services", async () => {
    const m = await newMechanic();
    await rejects(updateMechanicProfile(m, { baseCity: "Atlantis" }), "AREA_NOT_SERVICEABLE");
    await rejects(updateMechanicProfile(customer, { experienceYears: 2 }), "FORBIDDEN");
    await rejects(updateMechanicProfile(admin, { experienceYears: 2 }), "FORBIDDEN");
    await rejects(setMechanicSkills(customer, [acId]), "FORBIDDEN");
    await rejects(uploadMechanicDocument(customer, "selfie", fakeWebp()), "FORBIDDEN");
    await rejects(submitMechanicApplication(customer), "FORBIDDEN");
  });

  it("skills are replaced as a set; unknown or empty is refused", async () => {
    const m = await newMechanic();
    await setMechanicSkills(m, [acId, fridgeId, acId]);
    await setMechanicSkills(m, [fridgeId]);
    expect((await db.select().from(mechanicSkills).where(eq(mechanicSkills.mechanicId, m.userId))).map((s) => s.categoryId)).toEqual([fridgeId]);
    await rejects(setMechanicSkills(m, ["0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"]), "NOT_FOUND");
    await rejects(setMechanicSkills(m, []), "VALIDATION");
  });
});

describe("documents", () => {
  it("land privately under mechanic-docs/<id>/; re-upload replaces the file; owner + staff read only", async () => {
    const m = await newMechanic();
    const other = await newMechanic();
    const first = await uploadMechanicDocument(m, "id_front", fakeWebp(300, 1));
    const [file] = await db.select().from(files).where(eq(files.id, first.fileId));
    expect(file).toMatchObject({ kind: "mechanic_doc", ownerId: m.userId, mime: "image/webp", path: `mechanic-docs/${m.userId}/${first.fileId}.webp` });
    expect(existsSync(absolutePath(file!.path))).toBe(true);

    expect(await canReadFile(m, file!)).toBe(true);
    expect(await canReadFile(admin, file!)).toBe(true);
    expect(await canReadFile(other, file!)).toBe(false);
    expect(await canReadFile(customer, file!)).toBe(false);
    expect(await canReadFile(null, file!)).toBe(false);
    await rejects(getFileForRead(other, file!.id), "FORBIDDEN");

    const second = await uploadMechanicDocument(m, "id_front", fakeWebp(300, 2));
    expect(second.id).toBe(first.id); // same document row, new file
    expect(await db.select().from(files).where(eq(files.id, first.fileId))).toHaveLength(0);
    expect(existsSync(absolutePath(file!.path))).toBe(false);
    const docs = await docsOf(m.userId);
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({ docType: "id_front", fileId: second.fileId, status: "pending" });

    expect((await listMechanicDocuments(admin, m.userId)).map((d) => d.docType)).toEqual(["id_front"]);
    await rejects(listMechanicDocuments(other, m.userId), "FORBIDDEN");
  });

  it("only WebP/JPEG within the size limit; the certificate can be removed, required ones can't", async () => {
    const m = await newMechanic();
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    await rejects(uploadMechanicDocument(m, "selfie", png), "FILE_TYPE_NOT_ALLOWED");
    await rejects(uploadMechanicDocument(m, "selfie", fakeWebp(MECHANIC_DOC_MAX_BYTES + 1)), "FILE_TOO_LARGE");
    await rejects(uploadMechanicDocument(m, "aadhaar_full", fakeWebp()), "VALIDATION");
    await rejects(uploadMechanicDocument(m, "selfie", new Uint8Array()), "VALIDATION");

    const jpeg = new Uint8Array(200);
    jpeg.set([0xff, 0xd8, 0xff], 0);
    const cert = await uploadMechanicDocument(m, "certificate", jpeg);
    const [file] = await db.select().from(files).where(eq(files.id, cert.fileId));
    expect(file!.path).toMatch(/\.jpg$/);
    await uploadMechanicDocument(m, "selfie", fakeWebp());
    await rejects(removeMechanicDocument(m, "selfie"), "NOT_ALLOWED");
    await removeMechanicDocument(m, "certificate");
    expect((await docsOf(m.userId)).map((d) => d.docType)).toEqual(["selfie"]);
    expect(existsSync(absolutePath(file!.path))).toBe(false);
  });

  it("switching to another ID kind removes the ID photos (P3-T03); the same kind or a first choice keeps them", async () => {
    const m = await newMechanic();
    await uploadMechanicDocument(m, "id_front", fakeWebp(300, 1)); // uploaded before any kind was chosen
    await updateMechanicProfile(m, { idKind: "voter_id" });
    expect((await docsOf(m.userId)).map((d) => d.docType)).toEqual(["id_front"]);

    await uploadMechanicDocument(m, "id_back", fakeWebp(300, 2));
    await uploadMechanicDocument(m, "selfie", fakeWebp(300, 3));
    await uploadMechanicDocument(m, "certificate", fakeWebp(300, 4));
    await updateMechanicProfile(m, { idKind: "voter_id", experienceYears: 3 }); // unchanged kind
    expect(await docsOf(m.userId)).toHaveLength(4);

    const idPaths = (
      await db
        .select({ docType: mechanicDocuments.docType, path: files.path })
        .from(mechanicDocuments)
        .innerJoin(files, eq(files.id, mechanicDocuments.fileId))
        .where(eq(mechanicDocuments.mechanicId, m.userId))
    )
      .filter((d) => d.docType === "id_front" || d.docType === "id_back")
      .map((d) => d.path);
    expect(idPaths).toHaveLength(2);
    await updateMechanicProfile(m, { idKind: "pan" });
    expect((await docsOf(m.userId)).map((d) => d.docType).sort()).toEqual(["certificate", "selfie"]);
    const left = await db.select({ id: files.id }).from(files).where(eq(files.ownerId, m.userId));
    expect(left).toHaveLength(2);
    for (const path of idPaths) expect(existsSync(absolutePath(path))).toBe(false);
    expect((await getOwnApplication(m)).missing).toContain("id_front");
  });
});

describe("submit", () => {
  it("lists what is missing; PAN needs no back photo; complete → pending_review, then frozen", async () => {
    const m = await newMechanic();
    expect((await getOwnApplication(m)).missing).toEqual(["name", "experience", "languages", "selfie", "skills", "baseCity", "idKind", "id_front", "id_back"]);
    await expect(submitMechanicApplication(m)).rejects.toSatisfy(
      (e) => e instanceof AppError && e.code === "APPLICATION_INCOMPLETE" && e.message.startsWith("name,experience"),
    );

    await updateMechanicProfile(m, { fullName: "Suresh Paswan", experienceYears: 6, baseCity: "Begusarai", languages: ["hi"], idKind: "pan" });
    await setMechanicSkills(m, [acId]);
    await uploadMechanicDocument(m, "id_front", fakeWebp());
    expect((await getOwnApplication(m)).missing).toEqual(["selfie"]);
    await uploadMechanicDocument(m, "selfie", fakeWebp());
    await submitMechanicApplication(m);
    expect((await mechanicRow(m.userId)).status).toBe("pending_review");

    // Under review: nothing can change, and it can't be submitted twice.
    await rejects(updateMechanicProfile(m, { experienceYears: 7 }), "NOT_ALLOWED");
    await rejects(setMechanicSkills(m, [fridgeId]), "NOT_ALLOWED");
    await rejects(uploadMechanicDocument(m, "selfie", fakeWebp()), "NOT_ALLOWED");
    await rejects(submitMechanicApplication(m), "INVALID_TRANSITION");
  });
});

describe("staff review", () => {
  it("a mechanic can't approve themself or change their status", async () => {
    const m = await newMechanic();
    await completeApplication(m);
    await submitMechanicApplication(m);
    await rejects(reviewMechanic(m, m.userId, { approve: true }), "FORBIDDEN");
    await rejects(setMechanicStatus(m, m.userId, "approved"), "FORBIDDEN");
    await rejects(reviewMechanic(customer, m.userId, { approve: true }), "FORBIDDEN");
    expect((await mechanicRow(m.userId)).status).toBe("pending_review");
  });

  it("reject (reason + documents to redo) → fix → resubmit → approve; each step audited", async () => {
    const m = await newMechanic();
    await completeApplication(m);
    await rejects(reviewMechanic(admin, m.userId, { approve: true }), "INVALID_TRANSITION"); // still draft
    await submitMechanicApplication(m);

    await rejects(reviewMechanic(admin, m.userId, { approve: false }), "VALIDATION"); // reason required
    const now = new Date("2033-04-01T06:00:00Z");
    expect(await reviewMechanic(admin, m.userId, { approve: false, reason: "ID back photo is blurred", rejectDocs: ["id_back"] }, { now })).toBe("rejected");
    expect(await mechanicRow(m.userId)).toMatchObject({ status: "rejected", rejectionReason: "ID back photo is blurred", reviewedBy: admin.userId });
    expect((await mechanicRow(m.userId)).reviewedAt?.getTime()).toBe(now.getTime());
    expect((await docsOf(m.userId)).map((d) => [d.docType, d.status, d.reviewNote])).toEqual([
      ["id_front", "accepted", null],
      ["id_back", "rejected", "ID back photo is blurred"],
      ["selfie", "accepted", null],
    ]);

    // The rejected document must be uploaded again before resubmitting.
    expect((await getOwnApplication(m)).missing).toEqual(["id_back"]);
    await rejects(submitMechanicApplication(m), "APPLICATION_INCOMPLETE");
    await uploadMechanicDocument(m, "id_back", fakeWebp(300, 9));
    await submitMechanicApplication(m);
    expect(await mechanicRow(m.userId)).toMatchObject({ status: "pending_review", rejectionReason: null });

    expect(await reviewMechanic(admin, m.userId, { approve: true })).toBe("approved");
    expect((await mechanicRow(m.userId)).status).toBe("approved");
    expect((await docsOf(m.userId)).every((d) => d.status === "accepted")).toBe(true);
    await rejects(reviewMechanic(admin, m.userId, { approve: true }), "INVALID_TRANSITION");
    await rejects(updateMechanicProfile(m, { experienceYears: 9 }), "NOT_ALLOWED");

    const audit = await auditOf(m.userId);
    expect(audit.map((a) => [a.action, a.adminId, a.targetTable])).toEqual([
      ["mechanic.reject", admin.userId, "mechanics"],
      ["mechanic.approve", admin.userId, "mechanics"],
    ]);
    expect(audit[0]!.payload).toEqual({ reason: "ID back photo is blurred", rejectDocs: ["id_back"] });
  });

  it("suspend (goes offline, reason required) and reinstate; other moves are INVALID_TRANSITION", async () => {
    const m = await createTestMechanic("approved", [acId]);
    const draft = await newMechanic();
    created.push(m.userId);
    await db.update(mechanics).set({ isOnline: true }).where(eq(mechanics.id, m.userId));

    await rejects(setMechanicStatus(admin, m.userId, "suspended"), "VALIDATION");
    await rejects(setMechanicStatus(admin, m.userId, "rejected", "Not allowed here"), "VALIDATION");
    await setMechanicStatus(admin, m.userId, "suspended", "Customer complaints");
    expect(await mechanicRow(m.userId)).toMatchObject({ status: "suspended", isOnline: false });
    await rejects(setMechanicStatus(admin, m.userId, "suspended", "Customer complaints"), "INVALID_TRANSITION");
    await setMechanicStatus(admin, m.userId, "approved");
    expect((await mechanicRow(m.userId)).status).toBe("approved");
    await rejects(setMechanicStatus(admin, draft.userId, "suspended", "Customer complaints"), "INVALID_TRANSITION");
    await rejects(setMechanicStatus(admin, "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b", "approved"), "NOT_FOUND");

    expect((await auditOf(m.userId)).map((a) => [a.action, a.payload])).toEqual([
      ["mechanic.suspend", { from: "approved", reason: "Customer complaints" }],
      ["mechanic.reinstate", { from: "suspended", reason: null }],
    ]);
  });
});
