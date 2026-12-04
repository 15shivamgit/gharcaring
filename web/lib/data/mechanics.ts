import "server-only";
import { asc, desc, eq, inArray } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { mechanicDocuments, mechanicSkills, mechanics, profiles, serviceCategories, type Mechanic } from "@/lib/db/schema";
import type { DocumentStatus, DocumentType, MechanicStatus } from "@/lib/db/schema/enums";
import { applicationMissing, type MissingItem } from "@/lib/mechanics/application";
import { AppError } from "@/lib/errors";
import { isAdmin, type Actor } from "@/lib/auth/actor";

/*
 * Mechanics (03-data-model §3a): a mechanic reads their own row; staff read all. Customers see
 * only `MechanicPublic` — and only through booking reads for their own assigned bookings
 * (lib/data/bookings.ts). Writes go through services (approval etc., Phase 3).
 */

export type MechanicSkill = { categoryId: string; slug: string; nameEn: string; nameHi: string };

/** What a customer may know about their technician. Nothing else leaves this module for them. */
export type MechanicPublic = {
  id: string;
  fullName: string | null;
  avatarFileId: string | null;
  ratingAvg: number;
  ratingCount: number;
  jobsCompleted: number;
  skills: MechanicSkill[];
};

async function skillsFor(ids: string[]): Promise<Map<string, MechanicSkill[]>> {
  const map = new Map<string, MechanicSkill[]>();
  if (ids.length === 0) return map;
  const rows = await requireDb()
    .select({
      mechanicId: mechanicSkills.mechanicId,
      categoryId: serviceCategories.id,
      slug: serviceCategories.slug,
      nameEn: serviceCategories.nameEn,
      nameHi: serviceCategories.nameHi,
    })
    .from(mechanicSkills)
    .innerJoin(serviceCategories, eq(serviceCategories.id, mechanicSkills.categoryId))
    .where(inArray(mechanicSkills.mechanicId, ids))
    .orderBy(asc(serviceCategories.sortOrder));
  for (const { mechanicId, ...skill } of rows) {
    map.set(mechanicId, [...(map.get(mechanicId) ?? []), skill]);
  }
  return map;
}

/**
 * Public subset for one mechanic. Internal building block: callers must already have checked
 * that the viewer may see this mechanic (e.g. it is assigned to the viewer's booking).
 */
export async function getMechanicPublic(mechanicId: string): Promise<MechanicPublic | null> {
  const [row] = await requireDb()
    .select({
      id: mechanics.id,
      fullName: profiles.fullName,
      avatarFileId: profiles.avatarFileId,
      ratingAvg: mechanics.ratingAvg,
      ratingCount: mechanics.ratingCount,
      jobsCompleted: mechanics.jobsCompleted,
    })
    .from(mechanics)
    .innerJoin(profiles, eq(profiles.id, mechanics.id))
    .where(eq(mechanics.id, mechanicId))
    .limit(1);
  if (!row) return null;
  return { ...row, skills: (await skillsFor([row.id])).get(row.id) ?? [] };
}

export type MechanicWithSkills = Mechanic & { fullName: string | null; phone: string; skills: MechanicSkill[] };

async function withProfile(where: ReturnType<typeof eq> | undefined, limit?: number) {
  const query = requireDb()
    .select({ mechanic: mechanics, fullName: profiles.fullName, phone: profiles.phone })
    .from(mechanics)
    .innerJoin(profiles, eq(profiles.id, mechanics.id))
    .where(where)
    .orderBy(desc(mechanics.createdAt));
  const rows = limit ? await query.limit(limit) : await query;
  const skills = await skillsFor(rows.map((r) => r.mechanic.id));
  return rows.map((r) => ({ ...r.mechanic, fullName: r.fullName, phone: r.phone, skills: skills.get(r.mechanic.id) ?? [] }));
}

/** The signed-in mechanic's own record. */
export async function getOwnMechanic(actor: Actor): Promise<MechanicWithSkills> {
  const [row] = await withProfile(eq(mechanics.id, actor.userId), 1);
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

/** Just the signed-in mechanic's status, for routing (P3-T04). */
export async function getOwnMechanicStatus(actor: Actor): Promise<MechanicStatus> {
  if (actor.role !== "mechanic") throw new AppError("FORBIDDEN");
  const [row] = await requireDb().select({ status: mechanics.status }).from(mechanics).where(eq(mechanics.id, actor.userId)).limit(1);
  if (!row) throw new AppError("NOT_FOUND");
  return row.status;
}

export async function getMechanicForAdmin(actor: Actor, id: string): Promise<MechanicWithSkills> {
  if (!isAdmin(actor)) throw new AppError("FORBIDDEN");
  const [row] = await withProfile(eq(mechanics.id, id), 1);
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

/** Staff list, optionally by status (e.g. approved mechanics for manual assignment, P2-T10). */
export async function listMechanicsForAdmin(
  actor: Actor,
  { status }: { status?: MechanicStatus } = {},
): Promise<MechanicWithSkills[]> {
  if (!isAdmin(actor)) throw new AppError("FORBIDDEN");
  return withProfile(status ? eq(mechanics.status, status) : undefined);
}

export type MechanicDocumentView = {
  docType: DocumentType;
  /** Read through `/api/files/{id}` (owner + staff only, `private, no-store`). */
  fileId: string;
  status: DocumentStatus;
  reviewNote: string | null;
  updatedAt: Date;
};

/** A mechanic's documents — the mechanic themself, or staff. */
export async function listMechanicDocuments(actor: Actor, mechanicId: string): Promise<MechanicDocumentView[]> {
  if (actor.userId !== mechanicId && !isAdmin(actor)) throw new AppError("FORBIDDEN");
  return requireDb()
    .select({
      docType: mechanicDocuments.docType,
      fileId: mechanicDocuments.fileId,
      status: mechanicDocuments.status,
      reviewNote: mechanicDocuments.reviewNote,
      updatedAt: mechanicDocuments.updatedAt,
    })
    .from(mechanicDocuments)
    .where(eq(mechanicDocuments.mechanicId, mechanicId))
    .orderBy(asc(mechanicDocuments.docType));
}

export type OwnApplication = MechanicWithSkills & { documents: MechanicDocumentView[]; missing: MissingItem[] };

/** The signed-in mechanic's application: profile, skills, documents and what is still missing (P3-T01). */
export async function getOwnApplication(actor: Actor): Promise<OwnApplication> {
  if (actor.role !== "mechanic") throw new AppError("FORBIDDEN");
  const mechanic = await getOwnMechanic(actor);
  const documents = await listMechanicDocuments(actor, actor.userId);
  const missing = applicationMissing({
    fullName: mechanic.fullName,
    experienceYears: mechanic.experienceYears,
    baseCity: mechanic.baseCity,
    languages: mechanic.languages,
    idKind: mechanic.idKind,
    skillCount: mechanic.skills.length,
    documents,
  });
  return { ...mechanic, documents, missing };
}
