import "server-only";
import { and, eq, gte, isNull, lt, notExists, or, sql } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { withTxRetry } from "@/lib/db/retry";
import { mechanicLocations, mechanics } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { LAST_KNOWN_MAX_ACCURACY_M, LAST_KNOWN_MIN_GAP_MS } from "@/lib/tracking/last-known";
import { mechanicLocationInput } from "@/lib/validation/location";
import { queueNotifications } from "./notify";

/*
 * Mechanics' last-known location (P4-T06, 03-data-model `mechanic_locations`, 07 §3/§7).
 * `updateMechanicLocation` saves the partner app's fix (at most every 30 s, only while approved
 * and online); `setStaleMechanicsOffline` is the cron job that sets mechanics offline when their
 * app has gone quiet (and tells them, `set_offline`), and deletes last-known rows a day after
 * they went offline.
 */

/** No location (and no going online) for this long → set offline. */
export const STALE_ONLINE_MS = 20 * 60_000;
/** An offline mechanic's last-known row is deleted once it is this old (guides/05 §6). */
export const OFFLINE_LOCATION_TTL_MS = 24 * 60 * 60_000;
/** Mechanics set offline per run at most (the rest wait for the next run). */
const STALE_MAX = 2000;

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
 * going-online in the last 20 min → offline, each with a "You were set offline" notification
 * (P6-T03). One transaction per mechanic: the row lock comes first (the same lock as
 * updateMechanicLocation and setOnline), then the check, so a fix that lands meanwhile keeps that
 * mechanic online; running twice is harmless. Then deletes the last-known rows of offline
 * mechanics older than 24 h.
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
  const ids = (await db.select({ id: mechanics.id }).from(mechanics).where(stale).limit(STALE_MAX)).map((r) => r.id);
  for (const id of ids) {
    const done = await withTxRetry(() =>
      db.transaction(async (tx) => {
        // A plain locking read first: the check below then sees any fix committed before the lock.
        const [m] = await tx.select({ isOnline: mechanics.isOnline, onlineSince: mechanics.onlineSince }).from(mechanics).where(eq(mechanics.id, id)).for("update");
        if (!m?.isOnline || (m.onlineSince && m.onlineSince >= cutoff)) return false;
        const [fix] = await tx
          .select({ one: sql`1` })
          .from(mechanicLocations)
          .where(and(eq(mechanicLocations.mechanicId, id), gte(mechanicLocations.updatedAt, cutoff)))
          .limit(1);
        if (fix) return false;
        await tx.update(mechanics).set({ isOnline: false, onlineSince: null }).where(eq(mechanics.id, id));
        await queueNotifications(tx, [{ userId: id, type: "set_offline" }], now);
        return true;
      }),
    );
    if (done) setOffline++;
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
