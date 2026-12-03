import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { serviceCategories, type ServiceCategory } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import { isAdmin, type Actor } from "@/lib/auth/actor";
import { writeAudit } from "@/lib/services/audit";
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

/** All categories, inactive included (admin). */
export async function listAllCategories(actor: Actor): Promise<ServiceCategory[]> {
  if (!isAdmin(actor)) throw new AppError("FORBIDDEN");
  return requireDb().select().from(serviceCategories).orderBy(...ORDER);
}

async function byId(id: string): Promise<ServiceCategory> {
  const [row] = await requireDb().select().from(serviceCategories).where(eq(serviceCategories.id, id)).limit(1);
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

export async function createCategory(actor: Actor, input: unknown): Promise<ServiceCategory> {
  if (!isAdmin(actor)) throw new AppError("FORBIDDEN");
  const parsed = categoryInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
  const id = uuidv7();
  await requireDb().transaction(async (tx) => {
    await tx.insert(serviceCategories).values({ ...parsed.data, id });
    await writeAudit(tx, actor, { action: "category.create", targetTable: "service_categories", targetId: id, payload: { slug: parsed.data.slug } });
  });
  return byId(id);
}

export async function updateCategory(actor: Actor, id: string, input: unknown): Promise<ServiceCategory> {
  if (!isAdmin(actor)) throw new AppError("FORBIDDEN");
  const parsed = categoryUpdate.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
  await byId(id);
  if (Object.keys(parsed.data).length > 0) {
    await requireDb().transaction(async (tx) => {
      await tx.update(serviceCategories).set(parsed.data).where(eq(serviceCategories.id, id));
      await writeAudit(tx, actor, { action: "category.update", targetTable: "service_categories", targetId: id, payload: { changes: parsed.data } });
    });
  }
  return byId(id);
}
