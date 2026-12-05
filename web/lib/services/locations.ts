import "server-only";
import { and, eq, gte, inArray, isNull, lt, notExists, or, sql } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { withTxRetry } from "@/lib/db/retry";
import { mechanicLocations, mechanics } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { LAST_KNOWN_MAX_ACCURACY_M, LAST_KNOWN_MIN_GAP_MS } from "@/lib/tracking/last-known";
import { mechanicLocationInput } from "@/lib/validation/location";

/*
 * Mechanics' last-known location (P4-T06, 03-data-model `mechanic_locations`, 07 §3/§7).
 * `updateMechanicLocation` saves the partner app's fix (at most every 30 s, only while approved
 * and online); `setStaleMechanicsOffline` is the cron job that sets mechanics offline when their
 * app has gone quiet, and deletes last-known rows a day after they went offline.
 */

/** No location (and no going online) for this long → set offline. */
export const STALE_ONLINE_MS = 20 * 60_000;
/** An offline mechanic's last-known row is deleted once it is this old (guides/05 §6). */
export const OFFLINE_LOCATION_TTL_MS = 24 * 60 * 60_000;
const STALE_BATCH = 200;
const STALE_MAX_BATCHES = 10;

/** `online: false` tells the app to stop sending and show Offline. */
export type LocationResult = { saved: boolean; online: boolean };

export async function updateMechanicLocation(actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<LocationResult> {
  if (actor.role !== "mechanic") throw new AppError("FORBIDDEN");
  const parsed = mechanicLocationInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.issues[0]?.message);
  const fix = parsed.data;

  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      // The same lock as setOnline: a fix can't be saved after they went offline.
      const [mechanic] = await tx
        .select({ status: mechanics.status, isOnline: mechanics.isOnline })
        .from(mechanics)
        .where(eq(mechanics.id, actor.userId))
        .for("update");
      if (!mechanic) throw new AppError("FORBIDDEN", "no mechanics row");
      if (mechanic.status !== "approved" || !mechanic.isOnline) return { saved: false, online: false };
      if (fix.accuracy !== null && fix.accuracy > LAST_KNOWN_MAX_ACCURACY_M) return { saved: false, online: true };

      const [last] = await tx
        .select({ updatedAt: mechanicLocations.updatedAt })
        .from(mechanicLocations)
        .where(eq(mechanicLocations.mechanicId, actor.userId));
      if (last && now.getTime() - last.updatedAt.getTime() < LAST_KNOWN_MIN_GAP_MS) return { saved: false, online: true };

      const row = { lat: fix.lat, lng: fix.lng, heading: fix.heading, accuracyM: fix.accuracy, updatedAt: now };
      await tx
        .insert(mechanicLocations)
        .values({ mechanicId: actor.userId, ...row })
        .onDuplicateKeyUpdate({ set: row });
      return { saved: true, online: true };
    }),
  );
}

/**
 * Cron `stale-online-mechanics` (every 5 min): online mechanics with neither a location nor a
 * going-online in the last 20 min → offline. The update repeats the condition, so a fix that
 * lands between the select and the update keeps that mechanic online; running twice is harmless.
 * Then deletes the last-known rows of offline mechanics older than 24 h. The push "You were set
 * offline" comes with P6-T03.
 */
export async function setStaleMechanicsOffline({ now = new Date() }: { now?: Date } = {}): Promise<{ setOffline: number; cleared: number }> {
  const db = requireDb();
  const cutoff = new Date(now.getTime() - STALE_ONLINE_MS);
  const stale = and(
    eq(mechanics.isOnline, true),
    or(isNull(mechanics.onlineSince), lt(mechanics.onlineSince, cutoff)),
    notExists(
      db
        .select({ one: sql`1` })
        .from(mechanicLocations)
        .where(and(eq(mechanicLocations.mechanicId, mechanics.id), gte(mechanicLocations.updatedAt, cutoff))),
    ),
  );

  let setOffline = 0;
  for (let batch = 0; batch < STALE_MAX_BATCHES; batch++) {
    const ids = (await db.select({ id: mechanics.id }).from(mechanics).where(stale).limit(STALE_BATCH)).map((r) => r.id);
    if (ids.length === 0) break;
    const [result] = await db
      .update(mechanics)
      .set({ isOnline: false, onlineSince: null })
      .where(and(inArray(mechanics.id, ids), stale));
    setOffline += result.affectedRows;
    if (ids.length < STALE_BATCH) break;
  }

  const [deleted] = await db.delete(mechanicLocations).where(
    and(
      lt(mechanicLocations.updatedAt, new Date(now.getTime() - OFFLINE_LOCATION_TTL_MS)),
      notExists(
        db
          .select({ one: sql`1` })
          .from(mechanics)
          .where(and(eq(mechanics.id, mechanicLocations.mechanicId), eq(mechanics.isOnline, true))),
      ),
    ),
  );
  return { setOffline, cleared: deleted.affectedRows };
}
