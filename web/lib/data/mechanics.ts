import "server-only";
import { and, asc, count, desc, eq, inArray, isNull, like, or, type SQL } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { mechanicDocuments, mechanicSkills, mechanicWeeklyOff, mechanics, profiles, serviceCategories, stores, type Mechanic } from "@/lib/db/schema";
import type { DocumentStatus, DocumentType, EmploymentType, MechanicStatus } from "@/lib/db/schema/enums";
import { applicationMissing, type MissingItem } from "@/lib/mechanics/application";
import { offKey } from "@/lib/mechanics/schedule";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { cityScope, hasPermission } from "@/lib/auth/permissions";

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

export type MechanicWithSkills = Mechanic & {
  fullName: string | null;
  phone: string;
  avatarFileId: string | null;
  /** The partner deleted their account (P8-T02) / it was erased. */
  deletedAt: Date | null;
  anonymisedAt: Date | null;
  skills: MechanicSkill[];
};

async function withProfile(where: ReturnType<typeof eq> | undefined, limit?: number) {
  const query = requireDb()
    .select({
      mechanic: mechanics,
      fullName: profiles.fullName,
      phone: profiles.phone,
      avatarFileId: profiles.avatarFileId,
      deletedAt: profiles.deletedAt,
      anonymisedAt: profiles.anonymisedAt,
    })
    .from(mechanics)
    .innerJoin(profiles, eq(profiles.id, mechanics.id))
    .where(where)
    .orderBy(desc(mechanics.createdAt));
  const rows = limit ? await query.limit(limit) : await query;
  const skills = await skillsFor(rows.map((r) => r.mechanic.id));
  return rows.map((r) => ({
    ...r.mechanic,
    fullName: r.fullName,
    phone: r.phone,
    avatarFileId: r.avatarFileId,
    deletedAt: r.deletedAt,
    anonymisedAt: r.anonymisedAt,
    skills: skills.get(r.mechanic.id) ?? [],
  }));
}

/** The signed-in mechanic's own record. */
export async function getOwnMechanic(actor: Actor): Promise<MechanicWithSkills> {
  const [row] = await withProfile(eq(mechanics.id, actor.userId), 1);
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

/** Just the signed-in mechanic's status and employment type, for routing (P3-T04, P3-T15). */
export async function getOwnMechanicStatus(actor: Actor): Promise<{ status: MechanicStatus; employmentType: EmploymentType; isOnline: boolean }> {
  if (actor.role !== "mechanic") throw new AppError("FORBIDDEN");
  const [row] = await requireDb()
    .select({ status: mechanics.status, employmentType: mechanics.employmentType, isOnline: mechanics.isOnline })
    .from(mechanics)
    .where(eq(mechanics.id, actor.userId))
    .limit(1);
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

/** Technicians in the staff member's cities, or with no city yet (AC-T01); undefined = all. */
function inScope(actor: Actor): SQL | undefined {
  const scope = cityScope(actor);
  return scope ? or(isNull(mechanics.baseCity), inArray(mechanics.baseCity, scope)) : undefined;
}

export async function getMechanicForAdmin(actor: Actor, id: string): Promise<MechanicWithSkills> {
  if (!hasPermission(actor, "partner.view")) throw new AppError("FORBIDDEN");
  const [row] = await withProfile(eq(mechanics.id, id), 1);
  // Another city's technician answers like a missing one (09 §2).
  if (!row || !hasPermission(actor, "partner.view", row.baseCity)) throw new AppError("NOT_FOUND");
  return row;
}

/** Staff list, optionally by status (e.g. approved mechanics for manual assignment, P2-T10). */
export async function listMechanicsForAdmin(
  actor: Actor,
  { status }: { status?: MechanicStatus } = {},
): Promise<MechanicWithSkills[]> {
  if (!hasPermission(actor, "partner.view")) throw new AppError("FORBIDDEN");
  return withProfile(and(status ? eq(mechanics.status, status) : undefined, inScope(actor)));
}

export type MechanicDocumentView = {
  docType: DocumentType;
  /** Read through `/api/files/{id}` (owner + staff only, `private, no-store`). */
  fileId: string;
  status: DocumentStatus;
  reviewNote: string | null;
  updatedAt: Date;
};

/** A mechanic's documents — the mechanic themself, or staff who may see them (in their cities). */
export async function listMechanicDocuments(actor: Actor, mechanicId: string): Promise<MechanicDocumentView[]> {
  if (actor.userId !== mechanicId) {
    if (!hasPermission(actor, "partner.view")) throw new AppError("FORBIDDEN");
    const [m] = await requireDb().select({ baseCity: mechanics.baseCity }).from(mechanics).where(eq(mechanics.id, mechanicId)).limit(1);
    if (!m || !hasPermission(actor, "partner.view", m.baseCity)) throw new AppError("NOT_FOUND");
  }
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
  return withMissing(actor, await getOwnMechanic(actor));
}

/** A mechanic's application for staff filling it in for them (assisted onboarding, P3-T14). */
export async function getApplicationForAdmin(actor: Actor, id: string): Promise<OwnApplication> {
  if (!hasPermission(actor, "partner.onboard_assisted")) throw new AppError("FORBIDDEN");
  if (!UUID.test(id)) throw new AppError("NOT_FOUND");
  return withMissing(actor, await getMechanicForAdmin(actor, id));
}

async function withMissing(actor: Actor, mechanic: MechanicWithSkills): Promise<OwnApplication> {
  const documents = await listMechanicDocuments(actor, mechanic.id);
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

// ── Staff: partners table and partner detail (P3-T05, FR-D-04/05, 08-screens §1.5) ──────────

/** The tabs of /admin/partners. Draft registrations are not listed. */
export const ADMIN_PARTNER_TABS = ["pending_review", "approved", "rejected", "suspended"] as const satisfies readonly MechanicStatus[];
export type AdminPartnerTab = (typeof ADMIN_PARTNER_TABS)[number];

export const ADMIN_PARTNER_PAGE_SIZE = 25;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `%`, `_` and `\` match literally in LIKE (MySQL's default escape character is `\`). */
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** 4–10 digits (optionally +91) → mobile ending in them; anything else → name contains it. */
function partnerSearch(q: string): SQL | undefined {
  const digits = q.replace(/[\s-]/g, "").replace(/^\+?91(?=\d{10}$)/, "");
  if (/^\d{4,10}$/.test(digits)) return like(profiles.phone, `%${digits}`);
  const name = q.trim().replace(/\s+/g, " ");
  return name ? like(profiles.fullName, `%${escapeLike(name)}%`) : undefined;
}

/** `type`: partners or in-house technicians only (P3-T15); both when absent. */
export type AdminPartnerFilters = { status: AdminPartnerTab; type?: EmploymentType; q?: string; page?: number; pageSize?: number };

/**
 * Staff partners table: one status per tab, with the count of every tab. Applications are a
 * queue — oldest submission first; the other tabs show the most recently changed first.
 */
export async function listPartnersForAdmin(actor: Actor, filters: AdminPartnerFilters) {
  if (!hasPermission(actor, "partner.view")) throw new AppError("FORBIDDEN");
  const { status } = filters;
  const pageSize = Math.min(Math.max(filters.pageSize ?? ADMIN_PARTNER_PAGE_SIZE, 1), 100);
  const page = Math.max(Math.floor(filters.page ?? 1), 1);
  const search = filters.q?.trim() ? partnerSearch(filters.q) : undefined;
  const ofType = and(filters.type ? eq(mechanics.employmentType, filters.type) : undefined, inScope(actor));
  const condition = and(eq(mechanics.status, status), ofType, search);
  const order = status === "pending_review" ? [asc(mechanics.submittedAt), asc(mechanics.id)] : [desc(mechanics.updatedAt), desc(mechanics.id)];

  const db = requireDb();
  const [rows, [totalRow], byStatus] = await Promise.all([
    db
      .select({
        id: mechanics.id,
        fullName: profiles.fullName,
        phone: profiles.phone,
        avatarFileId: profiles.avatarFileId,
        baseCity: mechanics.baseCity,
        experienceYears: mechanics.experienceYears,
        ratingAvg: mechanics.ratingAvg,
        ratingCount: mechanics.ratingCount,
        jobsCompleted: mechanics.jobsCompleted,
        isOnline: mechanics.isOnline,
        employmentType: mechanics.employmentType,
        submittedAt: mechanics.submittedAt,
        reviewedAt: mechanics.reviewedAt,
        updatedAt: mechanics.updatedAt,
      })
      .from(mechanics)
      .innerJoin(profiles, eq(profiles.id, mechanics.id))
      .where(condition)
      .orderBy(...order)
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ n: count() }).from(mechanics).innerJoin(profiles, eq(profiles.id, mechanics.id)).where(condition),
    db.select({ status: mechanics.status, n: count() }).from(mechanics).where(ofType).groupBy(mechanics.status),
  ]);
  const skills = await skillsFor(rows.map((r) => r.id));
  const counts = Object.fromEntries(ADMIN_PARTNER_TABS.map((s) => [s, 0])) as Record<AdminPartnerTab, number>;
  for (const r of byStatus) if ((ADMIN_PARTNER_TABS as readonly string[]).includes(r.status)) counts[r.status as AdminPartnerTab] = Number(r.n);
  return {
    items: rows.map((r) => ({ ...r, skills: skills.get(r.id) ?? [] })),
    total: Number(totalRow?.n ?? 0),
    page,
    pageSize,
    counts,
  };
}

export type AdminPartnerRow = Awaited<ReturnType<typeof listPartnersForAdmin>>["items"][number];

export type AdminPartnerDetail = MechanicWithSkills & {
  documents: MechanicDocumentView[];
  reviewerName: string | null;
  onboardedByName: string | null;
  /** In-house technicians' home store (P3-T15). */
  store: { id: string; name: string } | null;
  /** Slots they don't work, as `offKey`s (P9-T03); empty = every slot. */
  weeklyOff: string[];
};

async function weeklyOffOf(mechanicId: string): Promise<string[]> {
  const rows = await requireDb()
    .select({ weekday: mechanicWeeklyOff.weekday, slot: mechanicWeeklyOff.timeSlot })
    .from(mechanicWeeklyOff)
    .where(eq(mechanicWeeklyOff.mechanicId, mechanicId));
  return rows.map((r) => offKey(r.weekday, r.slot));
}

/** The signed-in technician's own off slots (Profile → Working hours, P9-T03). */
export async function getOwnWeeklyOff(actor: Actor): Promise<string[]> {
  if (actor.role !== "mechanic") throw new AppError("FORBIDDEN");
  return weeklyOffOf(actor.userId);
}

/** One partner for the staff detail page: profile, skills, documents and who reviewed them. */
export async function getPartnerForAdmin(actor: Actor, id: string): Promise<AdminPartnerDetail> {
  if (!hasPermission(actor, "partner.view")) throw new AppError("FORBIDDEN");
  if (!UUID.test(id)) throw new AppError("NOT_FOUND");
  const mechanic = await getMechanicForAdmin(actor, id);
  const staffName = async (staffId: string | null) => {
    if (!staffId) return null;
    const [row] = await requireDb().select({ fullName: profiles.fullName, phone: profiles.phone }).from(profiles).where(eq(profiles.id, staffId)).limit(1);
    return row ? (row.fullName ?? row.phone) : null;
  };
  const storeOf = async (storeId: string | null) => {
    if (!storeId) return null;
    const [row] = await requireDb().select({ id: stores.id, name: stores.name }).from(stores).where(eq(stores.id, storeId)).limit(1);
    return row ?? null;
  };
  const [documents, reviewerName, onboardedByName, store, weeklyOff] = await Promise.all([
    listMechanicDocuments(actor, id),
    staffName(mechanic.reviewedBy),
    staffName(mechanic.onboardedBy),
    storeOf(mechanic.storeId),
    weeklyOffOf(id),
  ]);
  return { ...mechanic, documents, reviewerName, onboardedByName, store, weeklyOff };
}
