import "server-only";
import { asc, eq } from "drizzle-orm";
import { requireDb, type Db, type Tx } from "@/lib/db/client";
import { isUuid, uuidv7 } from "@/lib/db/ids";
import { serviceAreas, type ServiceArea } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { writeAudit } from "@/lib/services/audit";
import { addressServed, inAnyArea } from "@/lib/areas/rules";
import { CITIES } from "@/lib/catalog/cities";
import { areaErrors, areaInput, type AreaData } from "@/lib/validation/areas";

/*
 * Service areas (03-data-model `service_areas`, P4-T05): everyone reads active areas (through
 * `isServiceable` and booking step 2); staff with `areas.edit` read and write the areas of their
 * cities at /admin/areas. No delete: an area is switched off (the city's launch switch).
 */

/** Active areas, by city. */
export async function listActiveAreas(db: Db | Tx = requireDb()): Promise<ServiceArea[]> {
  return db.select().from(serviceAreas).where(eq(serviceAreas.isActive, true)).orderBy(asc(serviceAreas.city));
}

/** Inside any active area's circle (03 §4 `isServiceable`). A handful of rows, so checked in code. */
export async function isServiceable(lat: number, lng: number): Promise<boolean> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return inAnyArea({ lat, lng }, await listActiveAreas());
}

/** Whether an address can be booked now (06 §2): by its pin, or without one by its city. */
export async function isAddressServed(address: { lat: number | null; lng: number | null; city: string }, db: Db | Tx = requireDb()): Promise<boolean> {
  return addressServed(address, await listActiveAreas(db));
}

/** Every area in the staff member's cities, by city then id (admin). */
export async function listAreasForAdmin(actor: Actor): Promise<ServiceArea[]> {
  if (!hasPermission(actor, "areas.edit")) throw new AppError("FORBIDDEN");
  const rows = await requireDb().select().from(serviceAreas).orderBy(asc(serviceAreas.city), asc(serviceAreas.id));
  return rows.filter((a) => hasPermission(actor, "areas.edit", a.city));
}

/** One area; another city's answers NOT_FOUND (09 §2). */
export async function getAreaForAdmin(actor: Actor, id: string): Promise<ServiceArea> {
  if (!hasPermission(actor, "areas.edit")) throw new AppError("FORBIDDEN");
  if (!isUuid(id)) throw new AppError("NOT_FOUND");
  const [row] = await requireDb().select().from(serviceAreas).where(eq(serviceAreas.id, id)).limit(1);
  if (!row || !hasPermission(actor, "areas.edit", row.city)) throw new AppError("NOT_FOUND");
  return row;
}

/** VALIDATION's message is a JSON object field → error key, for the form. */
function parse(input: unknown): AreaData {
  const parsed = areaInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", JSON.stringify(areaErrors(parsed.error)));
  return parsed.data;
}

export async function createArea(actor: Actor, input: unknown): Promise<ServiceArea> {
  if (!hasPermission(actor, "areas.edit")) throw new AppError("FORBIDDEN");
  const data = parse(input);
  if (!hasPermission(actor, "areas.edit", data.city)) throw new AppError("FORBIDDEN");
  const id = uuidv7();
  await requireDb().transaction(async (tx) => {
    await tx.insert(serviceAreas).values({ ...data, id });
    await writeAudit(tx, actor, { action: "area.create", targetTable: "service_areas", targetId: id, payload: { after: data } });
  });
  return getAreaForAdmin(actor, id);
}

/** Writes only the fields that change; the audit row keeps their old and new values. */
export async function updateArea(actor: Actor, id: string, input: unknown): Promise<ServiceArea> {
  if (!hasPermission(actor, "areas.edit")) throw new AppError("FORBIDDEN");
  if (!isUuid(id)) throw new AppError("NOT_FOUND");
  const data = parse(input);
  await requireDb().transaction(async (tx) => {
    const [current] = await tx.select().from(serviceAreas).where(eq(serviceAreas.id, id)).for("update");
    if (!current || !hasPermission(actor, "areas.edit", current.city)) throw new AppError("NOT_FOUND");
    if (!hasPermission(actor, "areas.edit", data.city)) throw new AppError("FORBIDDEN"); // can't move it out of their cities
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(data)) {
      const old = current[field as keyof AreaData];
      if (old === value) continue;
      before[field] = old;
      after[field] = value;
    }
    if (Object.keys(after).length === 0) return;
    await tx.update(serviceAreas).set(after).where(eq(serviceAreas.id, id));
    await writeAudit(tx, actor, { action: "area.update", targetTable: "service_areas", targetId: id, payload: { before, after } });
  });
  return getAreaForAdmin(actor, id);
}

/** Our cities this staff member may give an area (English names). */
export function areaCitiesFor(actor: Actor): string[] {
  return CITIES.map((c) => c.en).filter((city) => hasPermission(actor, "areas.edit", city));
}
