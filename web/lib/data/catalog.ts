import "server-only";
import { isDeepStrictEqual } from "node:util";
import { and, asc, eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { serviceCategories, type ServiceCategory } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { writeAudit } from "@/lib/services/audit";
import { moveServiceSlug } from "@/lib/services/redirects";
import { markRedirectsStale } from "@/lib/redirects/runtime";
import { categoryInput, categoryUpdate } from "@/lib/validation/catalog";

/*
 * Service catalog (03-data-model §3a): everyone (signed out too) reads active categories;
 * staff read all and write (`catalog.edit`, = admin until staff roles exist).
 */

const ORDER = [asc(serviceCategories.sortOrder), asc(serviceCategories.nameEn)] as const;

/** Active categories in display order. Public. */
export async function listActiveCategories(): Promise<ServiceCategory[]> {
  return requireDb()
    .select()
    .from(serviceCategories)
    .where(eq(serviceCategories.isActive, true))
    .orderBy(...ORDER);
}

/** One active category by slug, or null. Public. */
export async function getActiveCategoryBySlug(slug: string): Promise<ServiceCategory | null> {
  const [row] = await requireDb()
    .select()
    .from(serviceCategories)
    .where(and(eq(serviceCategories.slug, slug), eq(serviceCategories.isActive, true)))
    .limit(1);
  return row ?? null;
}

/** Every category, hidden ones too: the services editor, and the bookings list filter (AC-T01). */
export async function listAllCategories(actor: Actor): Promise<ServiceCategory[]> {
  if (!hasPermission(actor, "catalog.edit") && !hasPermission(actor, "booking.view")) throw new AppError("FORBIDDEN");
  return requireDb().select().from(serviceCategories).orderBy(...ORDER);
}

async function byId(id: string): Promise<ServiceCategory> {
  const [row] = await requireDb().select().from(serviceCategories).where(eq(serviceCategories.id, id)).limit(1);
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

/** One category, inactive included (admin edit form). */
export async function getCategoryForAdmin(actor: Actor, id: string): Promise<ServiceCategory> {
  if (!hasPermission(actor, "catalog.edit")) throw new AppError("FORBIDDEN");
  return byId(id);
}

/** MySQL duplicate key on the unique slug. */
function isDuplicateSlug(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } };
  return e?.code === "ER_DUP_ENTRY" || e?.cause?.code === "ER_DUP_ENTRY";
}

export async function createCategory(actor: Actor, input: unknown): Promise<ServiceCategory> {
  if (!hasPermission(actor, "catalog.edit")) throw new AppError("FORBIDDEN");
  const parsed = categoryInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
  const id = uuidv7();
  try {
    await requireDb().transaction(async (tx) => {
      await tx.insert(serviceCategories).values({ ...parsed.data, id });
      await writeAudit(tx, actor, { action: "category.create", targetTable: "service_categories", targetId: id, payload: { after: parsed.data } });
    });
  } catch (error) {
    if (isDuplicateSlug(error)) throw new AppError("SLUG_TAKEN");
    throw error;
  }
  return byId(id);
}

/**
 * Partial update. Only fields whose value really changes are written, and the audit row keeps
 * their old and new values (09 §9). Existing bookings are untouched: they keep the fee they
 * were booked at (bookings.inspection_fee_paise is a snapshot). A new slug (AC-T21) adds 301s from
 * the old addresses and moves the SEO block and menu items, in the same transaction.
 */
export async function updateCategory(actor: Actor, id: string, input: unknown): Promise<ServiceCategory> {
  if (!hasPermission(actor, "catalog.edit")) throw new AppError("FORBIDDEN");
  const parsed = categoryUpdate.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
  let slugMoved = false;
  try {
    await requireDb().transaction(async (tx) => {
      const [current] = await tx.select().from(serviceCategories).where(eq(serviceCategories.id, id)).for("update");
      if (!current) throw new AppError("NOT_FOUND");
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      for (const [field, value] of Object.entries(parsed.data)) {
        const old = current[field as keyof ServiceCategory];
        // Deep compare: MySQL returns JSON objects with their keys re-ordered.
        if (isDeepStrictEqual(old ?? null, value ?? null)) continue;
        before[field] = old;
        after[field] = value;
      }
      if (Object.keys(after).length === 0) return;
      await tx.update(serviceCategories).set(after).where(eq(serviceCategories.id, id));
      const moved = typeof after.slug === "string" ? await moveServiceSlug(tx, actor, current.slug, after.slug) : undefined;
      slugMoved = moved !== undefined;
      await writeAudit(tx, actor, { action: "category.update", targetTable: "service_categories", targetId: id, payload: { before, after, ...(moved ? { moved } : {}) } });
    });
  } catch (error) {
    if (isDuplicateSlug(error)) throw new AppError("SLUG_TAKEN");
    throw error;
  }
  if (slugMoved) markRedirectsStale(); // committed: this process's proxy reloads before its next lookup
  return byId(id);
}
