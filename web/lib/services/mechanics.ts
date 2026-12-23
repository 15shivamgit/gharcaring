import "server-only";
import { and, count, eq, inArray } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { isUuid, uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import {
  files,
  mechanicActions,
  mechanicDocuments,
  mechanicSkills,
  mechanicWeeklyOff,
  mechanics,
  profiles,
  serviceAreas,
  serviceCategories,
  type Mechanic,
} from "@/lib/db/schema";
import type { DocumentType, MechanicStatus } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { canApprovePartner, hasPermission } from "@/lib/auth/permissions";
import { getSetting } from "@/lib/data/settings";
import { MECHANIC_DOC_MAX_BYTES, MECHANIC_DOC_MIMES } from "@/lib/files/limits";
import { detectImageMime, EXTENSION } from "@/lib/files/sniff";
import { removeStoredFile, saveFile } from "@/lib/files/storage";
import { applicationMissing, isEditable } from "@/lib/mechanics/application";
import { offKey, readOffSlots, workingSlotCount } from "@/lib/mechanics/schedule";
import {
  documentTypeInput,
  mechanicProfileInput,
  mechanicSkillsInput,
  reviewMechanicInput,
  setMechanicStatusInput,
  type ReviewMechanicInput,
} from "@/lib/validation/mechanic";
import { smsReady } from "@/lib/sms/config";
import { writeAudit } from "./audit";
import { queueSms } from "./sms";

/*
 * Technician onboarding and partner status (P3-T01, 03-data-model §4, FR-M-01…05, FR-D-04/05).
 *
 * The mechanic edits their own application only while it is `draft` or `rejected`, and only
 * through an allow-list (status, ratings, employment type, store and review fields are never
 * theirs to set). Staff move the status: review (pending_review → approved/rejected) and
 * suspend/reinstate — each in one transaction with its audit row.
 *
 * Assisted onboarding (P3-T14, FR-D-14): staff fill in the same application for a mechanic with
 * `{ onBehalfOf: mechanicId }` — the same rules, plus an audit row per change.
 */

type Locked = Pick<Mechanic, "id" | "status" | "idKind" | "baseCity">;

/** Staff acting for a mechanic (assisted onboarding, P3-T14). Absent = the mechanic themself. */
export type OnBehalf = { onBehalfOf?: string };

/** Whose application a call changes, and whether staff are doing it. */
type Target = { id: string; staff: boolean };

function requireMechanic(actor: Actor) {
  if (actor.role !== "mechanic") throw new AppError("FORBIDDEN");
}

function targetOf(actor: Actor, onBehalfOf: string | undefined): Target {
  if (onBehalfOf === undefined) {
    requireMechanic(actor);
    return { id: actor.userId, staff: false };
  }
  if (!hasPermission(actor, "partner.onboard_assisted")) throw new AppError("FORBIDDEN");
  if (!isUuid(onBehalfOf)) throw new AppError("NOT_FOUND");
  return { id: onBehalfOf, staff: true };
}

/** One audit row per change staff make for a mechanic — field names only, never the values. */
async function auditAssisted(tx: Tx, actor: Actor, target: Target, payload: Record<string, unknown>, action = "mechanic.assisted_edit") {
  if (target.staff) await writeAudit(tx, actor, { action, targetTable: "mechanics", targetId: target.id, payload });
}

async function lockMechanic(tx: Tx, id: string): Promise<Locked | null> {
  const [row] = await tx
    .select({ id: mechanics.id, status: mechanics.status, idKind: mechanics.idKind, baseCity: mechanics.baseCity })
    .from(mechanics)
    .where(eq(mechanics.id, id))
    .for("update");
  return row ?? null;
}

/** Staff may fill in only applications in their cities (or with no city yet, AC-T01). */
function inStaffScope(actor: Actor, target: Target, row: Locked | null): row is Locked {
  return Boolean(row && (!target.staff || hasPermission(actor, "partner.onboard_assisted", row.baseCity)));
}

/** The target's row, locked, still editable. */
async function lockEditable(tx: Tx, actor: Actor, target: Target): Promise<Locked> {
  const row = await lockMechanic(tx, target.id);
  if (!inStaffScope(actor, target, row)) throw new AppError("NOT_FOUND");
  if (!isEditable(row.status)) throw new AppError("NOT_ALLOWED", `status ${row.status}`);
  return row;
}

function parse<T>(schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { message: string } } }, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) throw new AppError("VALIDATION", r.error.message);
  return r.data;
}

// ── The mechanic's own application ───────────────────────────────────────────

/**
 * Saves the given profile fields (one wizard step at a time). Switching to a different ID kind
 * deletes the ID photos, which show the other ID (P3-T03); their files go after commit.
 */
export async function updateMechanicProfile(actor: Actor, input: unknown, { onBehalfOf }: OnBehalf = {}): Promise<void> {
  const target = targetOf(actor, onBehalfOf);
  const data = parse(mechanicProfileInput, input);

  const removedPaths = await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const locked = await lockEditable(tx, actor, target);
      if (data.baseCity !== undefined) {
        const [area] = await tx
          .select({ city: serviceAreas.city })
          .from(serviceAreas)
          .where(and(eq(serviceAreas.city, data.baseCity), eq(serviceAreas.isActive, true)))
          .limit(1);
        if (!area) throw new AppError("AREA_NOT_SERVICEABLE");
        // Staff can't move an application out of their cities.
        if (target.staff && !hasPermission(actor, "partner.onboard_assisted", data.baseCity)) throw new AppError("FORBIDDEN");
      }

      const patch: Partial<typeof mechanics.$inferInsert> = {};
      if (data.experienceYears !== undefined) patch.experienceYears = data.experienceYears;
      if (data.bio !== undefined) patch.bio = data.bio;
      if (data.baseCity !== undefined) patch.baseCity = data.baseCity;
      if (data.serviceRadiusKm !== undefined) patch.serviceRadiusKm = data.serviceRadiusKm;
      if (data.languages !== undefined) patch.languages = data.languages;
      if (data.idKind !== undefined) patch.idKind = data.idKind;
      if (data.upiId !== undefined) patch.upiId = data.upiId;
      if (data.bankAccountNumber !== undefined) {
        // Phase 7 decides how (and whether) to keep the full number; until then only the last 4.
        patch.bankAccountName = data.bankAccountName ?? null;
        patch.bankAccountNumberLast4 = data.bankAccountNumber ? data.bankAccountNumber.slice(-4) : null;
        patch.bankIfsc = data.bankIfsc ?? null;
      }
      if (Object.keys(patch).length) await tx.update(mechanics).set(patch).where(eq(mechanics.id, target.id));
      if (data.fullName !== undefined) await tx.update(profiles).set({ fullName: data.fullName }).where(eq(profiles.id, target.id));
      await auditAssisted(tx, actor, target, { step: "profile", fields: Object.keys(data) });

      if (data.idKind === undefined || locked.idKind === null || data.idKind === locked.idKind) return [];
      const idPhotos = await tx
        .select({ id: mechanicDocuments.id, fileId: mechanicDocuments.fileId, path: files.path })
        .from(mechanicDocuments)
        .innerJoin(files, eq(files.id, mechanicDocuments.fileId))
        .where(and(eq(mechanicDocuments.mechanicId, target.id), inArray(mechanicDocuments.docType, ID_PHOTOS)));
      if (idPhotos.length === 0) return [];
      await tx.delete(mechanicDocuments).where(inArray(mechanicDocuments.id, idPhotos.map((d) => d.id)));
      await tx.delete(files).where(inArray(files.id, idPhotos.map((d) => d.fileId)));
      return idPhotos.map((d) => d.path);
    }),
  );
  for (const path of removedPaths) await removeStoredFile(path).catch(() => {});
}

const ID_PHOTOS: DocumentType[] = ["id_front", "id_back"];

/** Replaces the mechanic's skills with 1–20 active services. */
export async function setMechanicSkills(actor: Actor, categoryIds: unknown, { onBehalfOf }: OnBehalf = {}): Promise<void> {
  const target = targetOf(actor, onBehalfOf);
  const ids = parse(mechanicSkillsInput, categoryIds);

  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      await lockEditable(tx, actor, target);
      const [active] = await tx
        .select({ n: count() })
        .from(serviceCategories)
        .where(and(inArray(serviceCategories.id, ids), eq(serviceCategories.isActive, true)));
      if ((active?.n ?? 0) !== ids.length) throw new AppError("NOT_FOUND", "category");
      await tx.delete(mechanicSkills).where(eq(mechanicSkills.mechanicId, target.id));
      await tx.insert(mechanicSkills).values(ids.map((categoryId) => ({ mechanicId: target.id, categoryId })));
      await auditAssisted(tx, actor, target, { step: "skills", categoryIds: ids });
    }),
  );
}

/**
 * Uploads (or replaces) one document. The file is written first so the DB never points at a
 * missing file; the replaced file row goes in the same transaction and its bytes after commit.
 */
export async function uploadMechanicDocument(
  actor: Actor,
  docType: unknown,
  bytes: Uint8Array,
  { onBehalfOf }: OnBehalf = {},
): Promise<{ id: string; fileId: string }> {
  const target = targetOf(actor, onBehalfOf);
  const type = parse(documentTypeInput, docType);
  if (bytes.byteLength === 0) throw new AppError("VALIDATION", "Empty file");
  if (bytes.byteLength > MECHANIC_DOC_MAX_BYTES) throw new AppError("FILE_TOO_LARGE");
  const mime = detectImageMime(bytes);
  if (!mime || !MECHANIC_DOC_MIMES.includes(mime)) throw new AppError("FILE_TYPE_NOT_ALLOWED");

  // Cheap check before touching the disk; the transaction checks again under the lock.
  const [current] = await requireDb().select({ status: mechanics.status }).from(mechanics).where(eq(mechanics.id, target.id)).limit(1);
  if (!current) throw new AppError("NOT_FOUND");
  if (!isEditable(current.status)) throw new AppError("NOT_ALLOWED", `status ${current.status}`);

  const fileId = uuidv7();
  // Built only from server values (the checked mechanic id + new id) — never from the upload.
  const relative = `mechanic-docs/${target.id}/${fileId}.${EXTENSION[mime]}`;
  await saveFile(relative, bytes);

  try {
    const { id, oldPath } = await withTxRetry(() =>
      requireDb().transaction(async (tx) => {
        await lockEditable(tx, actor, target);
        // The mechanic owns their documents, also when staff took the photo.
        await tx.insert(files).values({ id: fileId, ownerId: target.id, kind: "mechanic_doc", path: relative, mime, sizeBytes: bytes.byteLength });
        await auditAssisted(tx, actor, target, { step: "documents", docType: type });
        const [existing] = await tx
          .select({ id: mechanicDocuments.id, fileId: mechanicDocuments.fileId, path: files.path })
          .from(mechanicDocuments)
          .innerJoin(files, eq(files.id, mechanicDocuments.fileId))
          .where(and(eq(mechanicDocuments.mechanicId, target.id), eq(mechanicDocuments.docType, type)));
        if (!existing) {
          const docId = uuidv7();
          await tx.insert(mechanicDocuments).values({ id: docId, mechanicId: target.id, docType: type, fileId });
          return { id: docId, oldPath: null };
        }
        await tx.update(mechanicDocuments).set({ fileId, status: "pending", reviewNote: null }).where(eq(mechanicDocuments.id, existing.id));
        await tx.delete(files).where(eq(files.id, existing.fileId));
        return { id: existing.id, oldPath: existing.path };
      }),
    );
    if (oldPath) await removeStoredFile(oldPath).catch(() => {});
    return { id, fileId };
  } catch (error) {
    await removeStoredFile(relative).catch(() => {});
    throw error;
  }
}

/** Removes the optional certificate (required documents are replaced, not removed). */
export async function removeMechanicDocument(actor: Actor, docType: unknown, { onBehalfOf }: OnBehalf = {}): Promise<void> {
  const target = targetOf(actor, onBehalfOf);
  const type = parse(documentTypeInput, docType);
  if (type !== "certificate") throw new AppError("NOT_ALLOWED");

  const path = await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      await lockEditable(tx, actor, target);
      const [doc] = await tx
        .select({ id: mechanicDocuments.id, fileId: mechanicDocuments.fileId, path: files.path })
        .from(mechanicDocuments)
        .innerJoin(files, eq(files.id, mechanicDocuments.fileId))
        .where(and(eq(mechanicDocuments.mechanicId, target.id), eq(mechanicDocuments.docType, type)));
      if (!doc) return null;
      await tx.delete(mechanicDocuments).where(eq(mechanicDocuments.id, doc.id));
      await tx.delete(files).where(eq(files.id, doc.fileId));
      await auditAssisted(tx, actor, target, { step: "documents", docType: type, removed: true });
      return doc.path;
    }),
  );
  if (path) await removeStoredFile(path).catch(() => {});
}

/** draft / rejected → pending_review, once everything required is there. */
export async function submitMechanicApplication(actor: Actor, { onBehalfOf }: OnBehalf = {}): Promise<void> {
  const target = targetOf(actor, onBehalfOf);
  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const locked = await lockMechanic(tx, target.id);
      if (!inStaffScope(actor, target, locked)) throw new AppError("NOT_FOUND");
      if (!isEditable(locked.status)) throw new AppError("INVALID_TRANSITION", `from ${locked.status}`);

      const [row] = await tx
        .select({ fullName: profiles.fullName, experienceYears: mechanics.experienceYears, baseCity: mechanics.baseCity, languages: mechanics.languages })
        .from(mechanics)
        .innerJoin(profiles, eq(profiles.id, mechanics.id))
        .where(eq(mechanics.id, target.id));
      const [skills] = await tx.select({ n: count() }).from(mechanicSkills).where(eq(mechanicSkills.mechanicId, target.id));
      const documents = await tx
        .select({ docType: mechanicDocuments.docType, status: mechanicDocuments.status })
        .from(mechanicDocuments)
        .where(eq(mechanicDocuments.mechanicId, target.id));
      const missing = applicationMissing({
        fullName: row!.fullName,
        experienceYears: row!.experienceYears,
        baseCity: row!.baseCity,
        languages: row!.languages,
        idKind: locked.idKind,
        skillCount: skills?.n ?? 0,
        documents,
      });
      if (missing.length) throw new AppError("APPLICATION_INCOMPLETE", missing.join(","));

      await tx
        .update(mechanics)
        .set({ status: "pending_review", submittedAt: new Date(), rejectionReason: null })
        .where(eq(mechanics.id, target.id));
      await auditAssisted(tx, actor, target, {}, "mechanic.assisted_submit");
      // Staff submitted it for the first time: "Welcome — log in with this number" (P6-T10).
      if (onBehalfOf !== undefined && locked.status === "draft" && smsReady("partner_welcome")) {
        await queueSms(tx, [{ userId: target.id, template: "partner_welcome" }]);
      }
    }),
  );
}

// ── The working partner ──────────────────────────────────────────────────────

/**
 * The Online/Offline switch (P3-T06, FR-M-06). Only an approved partner can go online; going
 * offline is always allowed. Returns the saved value.
 */
export async function setOnline(actor: Actor, isOnline: unknown): Promise<boolean> {
  requireMechanic(actor);
  if (typeof isOnline !== "boolean") throw new AppError("VALIDATION", "isOnline must be a boolean");

  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const locked = await lockMechanic(tx, actor.userId);
      if (!locked) throw new AppError("NOT_FOUND");
      if (isOnline && locked.status !== "approved") throw new AppError("MECHANIC_NOT_APPROVED", `status ${locked.status}`);
      // online_since: the stale job's grace period before the first location arrives (P4-T06).
      await tx
        .update(mechanics)
        .set({ isOnline, onlineSince: isOnline ? new Date() : null })
        .where(eq(mechanics.id, actor.userId));
      return isOnline;
    }),
  );
}

/**
 * Profile → Working hours → Save (P9-T03, 06 §3.1): replaces the slots the technician doesn't work.
 * `off` = "weekday:slot" values; at least one enabled slot must stay on in the week.
 */
export async function setWeeklySchedule(actor: Actor, input: unknown): Promise<string[]> {
  requireMechanic(actor);
  const off = readOffSlots((input as { off?: unknown } | null)?.off);
  if (!off) throw new AppError("VALIDATION", "off must be up to 28 weekday:slot values");
  const keys = new Set(off.map((o) => offKey(o.weekday, o.slot)));
  if (workingSlotCount(keys, await getSetting("slots_enabled")) === 0) throw new AppError("SCHEDULE_EMPTY");

  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const locked = await lockMechanic(tx, actor.userId);
      if (!locked) throw new AppError("NOT_FOUND");
      if (locked.status !== "approved") throw new AppError("MECHANIC_NOT_APPROVED", `status ${locked.status}`);
      await tx.delete(mechanicWeeklyOff).where(eq(mechanicWeeklyOff.mechanicId, actor.userId));
      if (off.length) await tx.insert(mechanicWeeklyOff).values(off.map((o) => ({ mechanicId: actor.userId, weekday: o.weekday, timeSlot: o.slot })));
      return [...keys];
    }),
  );
}

// ── Staff ─────────────────────────────────────────────────────────────────────

/** Approve, or reject with a reason (and optionally which documents must be uploaded again). */
export async function reviewMechanic(actor: Actor, mechanicId: string, input: ReviewMechanicInput, { now = new Date() } = {}): Promise<MechanicStatus> {
  // Approving: `partner.approve`, or a field agent while `field_can_approve` is on. Rejecting:
  // `partner.approve` only (09 §2). Both in the partner's city.
  const fieldCanApprove = await getSetting("field_can_approve");
  const allowed = (city?: string | null) => (input?.approve === true ? canApprovePartner(actor, fieldCanApprove, city) : hasPermission(actor, "partner.approve", city));
  if (!allowed()) throw new AppError("FORBIDDEN");
  const data = parse(reviewMechanicInput, input);

  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const locked = await lockMechanic(tx, mechanicId);
      if (!locked || !hasPermission(actor, "partner.view", locked.baseCity)) throw new AppError("NOT_FOUND");
      if (!allowed(locked.baseCity)) throw new AppError("FORBIDDEN");
      if (locked.status !== "pending_review") throw new AppError("INVALID_TRANSITION", `from ${locked.status}`);

      const status: MechanicStatus = data.approve ? "approved" : "rejected";
      await tx
        .update(mechanics)
        .set({ status, rejectionReason: data.approve ? null : data.reason!, reviewedBy: actor.userId, reviewedAt: now })
        .where(eq(mechanics.id, mechanicId));

      const redo: DocumentType[] = data.approve ? [] : (data.rejectDocs ?? []);
      await tx.update(mechanicDocuments).set({ status: "accepted", reviewNote: null }).where(eq(mechanicDocuments.mechanicId, mechanicId));
      if (redo.length) {
        await tx
          .update(mechanicDocuments)
          .set({ status: "rejected", reviewNote: data.reason! })
          .where(and(eq(mechanicDocuments.mechanicId, mechanicId), inArray(mechanicDocuments.docType, redo)));
      }

      await writeAudit(tx, actor, {
        action: data.approve ? "mechanic.approve" : "mechanic.reject",
        targetTable: "mechanics",
        targetId: mechanicId,
        payload: data.approve ? { reason: data.reason ?? null } : { reason: data.reason, rejectDocs: redo },
      });
      // The mechanic is notified after commit once notifications exist (Phase 6).
      return status;
    }),
  );
}

/** Suspend an approved partner (goes offline) or reinstate a suspended one. */
export async function setMechanicStatus(actor: Actor, mechanicId: string, status: unknown, reason?: string | null): Promise<void> {
  if (!hasPermission(actor, "partner.suspend")) throw new AppError("FORBIDDEN");
  const data = parse(setMechanicStatusInput, { status, ...(reason ? { reason } : {}) });

  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const locked = await lockMechanic(tx, mechanicId);
      if (!locked || !hasPermission(actor, "partner.suspend", locked.baseCity)) throw new AppError("NOT_FOUND");
      const from = locked.status;
      const ok = (data.status === "suspended" && from === "approved") || (data.status === "approved" && from === "suspended");
      if (!ok) throw new AppError("INVALID_TRANSITION", `${from} → ${data.status}`);

      await tx
        .update(mechanics)
        .set(data.status === "suspended" ? { status: "suspended", isOnline: false, onlineSince: null } : { status: "approved" })
        .where(eq(mechanics.id, mechanicId));
      // The quality actions history on the partner page (AC-T06).
      await tx.insert(mechanicActions).values({
        id: uuidv7(),
        mechanicId,
        type: data.status === "suspended" ? "suspend" : "reinstate",
        reason: data.reason ?? null,
        createdBy: actor.userId,
        createdAt: new Date(),
      });
      await writeAudit(tx, actor, {
        action: data.status === "suspended" ? "mechanic.suspend" : "mechanic.reinstate",
        targetTable: "mechanics",
        targetId: mechanicId,
        payload: { from, reason: data.reason ?? null },
      });
    }),
  );
}
