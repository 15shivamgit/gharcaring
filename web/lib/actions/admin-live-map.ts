"use server";

import { adminAction } from "@/lib/auth/admin-action";
import { getLiveMap } from "@/lib/data/admin-live-map";
import { parseLiveMapStatus, type LiveMapData } from "@/lib/admin/live-map";

/** The admin live map's 30 s poll (P5-T07, 07 §8): bookings, technicians and the unpinned count for the filters. */
export const refreshLiveMapAction = adminAction("booking.assign", async (actor, filters: unknown): Promise<LiveMapData> => {
  const f = typeof filters === "object" && filters !== null ? (filters as Record<string, unknown>) : {};
  const city = typeof f.city === "string" && f.city ? f.city.slice(0, 64) : null;
  return getLiveMap(actor, { city, status: parseLiveMapStatus(f.status) });
});
