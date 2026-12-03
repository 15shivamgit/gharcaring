import "server-only";
import { asc, eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { serviceAreas, type ServiceArea } from "@/lib/db/schema";
import { distanceKm } from "@/lib/utils/geo";

/** Service areas (03-data-model §3a): everyone reads active areas. Admin editing comes with the admin console. */
export async function listActiveAreas(): Promise<ServiceArea[]> {
  return requireDb()
    .select()
    .from(serviceAreas)
    .where(eq(serviceAreas.isActive, true))
    .orderBy(asc(serviceAreas.city));
}

/** Inside any active area's circle (03-data-model §4 `isServiceable`). A handful of rows, so done in JS. */
export async function isServiceable(lat: number, lng: number): Promise<boolean> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  const areas = await listActiveAreas();
  return areas.some((a) => distanceKm({ lat, lng }, { lat: a.centerLat, lng: a.centerLng }) <= a.radiusKm);
}
