import "server-only";
import { isDeepStrictEqual } from "node:util";
import { asc, count, eq, inArray } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { isUuid, uuidv7 } from "@/lib/db/ids";
import { mechanics, profiles, serviceAreas, stores, type Store } from "@/lib/db/schema";
import type { MechanicStatus } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { cityScope, hasPermission } from "@/lib/auth/permissions";
import { writeAudit } from "@/lib/services/audit";
import { storeInput, type StoreData } from "@/lib/validation/stores";

/*
 * Stores (03-data-model `stores`, ADR-028, P3-T15): everyone reads active stores (the Contact
 * page, through lib/stores/cached.ts); staff read all and write (`areas.edit`, = admin until
 * staff roles exist). No delete: a store is deactivated and its technicians keep `store_id`.
 */

const ORDER = [asc(stores.city), asc(stores.name)] as const;

/** Active stores, by city then name. Public. */
export async function listActiveStores(): Promise<Store[]> {
  return requireDb().select().from(stores).where(eq(stores.isActive, true)).orderBy(...ORDER);
}

export type AdminStoreRow = Store & { technicians: number };

/** Every store with its number of in-house technicians (admin). */
export async function listStoresForAdmin(actor: Actor): Promise<AdminStoreRow[]> {
  if (!hasPermission(actor, "areas.edit")) throw new AppError("FORBIDDEN");
  const scope = cityScope(actor);
  const db = requireDb();
  const [rows, counts] = await Promise.all([
    db
      .select()
      .from(stores)
      .where(scope ? inArray(stores.city, scope) : undefined)
      .orderBy(...ORDER),
    db.select({ storeId: mechanics.storeId, n: count() }).from(mechanics).where(eq(mechanics.employmentType, "in_house")).groupBy(mechanics.storeId),
  ]);
  const byStore = new Map(counts.map((c) => [c.storeId, Number(c.n)]));
  return rows.map((s) => ({ ...s, technicians: byStore.get(s.id) ?? 0 }));
}

export type StoreTechnician = { id: string; fullName: string | null; phone: string; status: MechanicStatus; isOnline: boolean };

/** One store and its in-house technicians (admin edit page). */
export async function getStoreForAdmin(actor: Actor, id: string): Promise<Store & { technicians: StoreTechnician[] }> {
  if (!hasPermission(actor, "areas.edit")) throw new AppError("FORBIDDEN");
  const store = await byId(id);
  if (!hasPermission(actor, "areas.edit", store.city)) throw new AppError("NOT_FOUND"); // another city's (09 §2)
  const technicians = await requireDb()
    .select({ id: mechanics.id, fullName: profiles.fullName, phone: profiles.phone, status: mechanics.status, isOnline: mechanics.isOnline })
    .from(mechanics)
    .innerJoin(profiles, eq(profiles.id, mechanics.id))
    .where(eq(mechanics.storeId, id))
    .orderBy(asc(profiles.fullName));
  return { ...store, technicians };
}

/** Cities a store can be in: every service-area city (a store may open before the city goes live). */
export async function listStoreCities(actor: Actor): Promise<string[]> {
  if (!hasPermission(actor, "areas.edit")) throw new AppError("FORBIDDEN");
  const rows = await requireDb().selectDistinct({ city: serviceAreas.city }).from(serviceAreas).orderBy(asc(serviceAreas.city));
  return rows.map((r) => r.city).filter((city) => hasPermission(actor, "areas.edit", city));
}

async function byId(id: string): Promise<Store> {
  if (!isUuid(id)) throw new AppError("NOT_FOUND");
  const [row] = await requireDb().select().from(stores).where(eq(stores.id, id)).limit(1);
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

function parse(input: unknown): StoreData {
  const parsed = storeInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
  return parsed.data;
}

async function requireAreaCity(city: string): Promise<void> {
  const [row] = await requireDb().select({ n: count() }).from(serviceAreas).where(eq(serviceAreas.city, city));
  if (!row?.n) throw new AppError("VALIDATION", "city is not a service-area city");
}

export async function createStore(actor: Actor, input: unknown): Promise<Store> {
  if (!hasPermission(actor, "areas.edit")) throw new AppError("FORBIDDEN");
  const data = parse(input);
  if (!hasPermission(actor, "areas.edit", data.city)) throw new AppError("FORBIDDEN");
  await requireAreaCity(data.city);
  const id = uuidv7();
  await requireDb().transaction(async (tx) => {
    await tx.insert(stores).values({ ...data, id });
    await writeAudit(tx, actor, { action: "store.create", targetTable: "stores", targetId: id, payload: { after: data } });
  });
  return byId(id);
}

/** Writes only the fields that change; the audit row keeps their old and new values. */
export async function updateStore(actor: Actor, id: string, input: unknown): Promise<Store> {
  if (!hasPermission(actor, "areas.edit")) throw new AppError("FORBIDDEN");
  if (!isUuid(id)) throw new AppError("NOT_FOUND");
  const data = parse(input);
  await requireDb().transaction(async (tx) => {
    const [current] = await tx.select().from(stores).where(eq(stores.id, id)).for("update");
    if (!current || !hasPermission(actor, "areas.edit", current.city)) throw new AppError("NOT_FOUND");
    if (!hasPermission(actor, "areas.edit", data.city)) throw new AppError("FORBIDDEN"); // can't move it out of their cities
    if (data.city !== current.city) await requireAreaCity(data.city);
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(data)) {
      const old = current[field as keyof Store];
      // Deep compare: MySQL returns JSON objects with their keys re-ordered.
      if (isDeepStrictEqual(old ?? null, value ?? null)) continue;
      before[field] = old;
      after[field] = value;
    }
    if (Object.keys(after).length === 0) return;
    await tx.update(stores).set(after).where(eq(stores.id, id));
    await writeAudit(tx, actor, { action: "store.update", targetTable: "stores", targetId: id, payload: { before, after } });
  });
  return byId(id);
}
