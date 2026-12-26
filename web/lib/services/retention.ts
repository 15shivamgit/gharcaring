import "server-only";
import { and, asc, eq, exists, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { withTxRetry } from "@/lib/db/retry";
import { adminAuditLog, analyticsEvents, bookingEvents, bookingOffers, bookingPhotos, bookings, files, notifications, rateLimit, session } from "@/lib/db/schema";
import { removeStoredDir } from "@/lib/files/storage";
import { cleanEndedBookings } from "./ended-bookings";

/*
 * Cron data-retention, daily (P8-T19, 03 §7): deletes what the privacy policy says we keep only for a
 * while and no other job deletes. Change a time here only together with the policy (`cmsPages.privacy`
 * in messages) and guides/05 §6.
 */

const DAY = 24 * 60 * 60_000;

export const KEEP_MS = {
  /** From the day the booking was completed or cancelled. */
  bookingPhotos: 90 * DAY,
  /** The reports look back as far (REPORT_MAX_DAYS). */
  statistics: 180 * DAY,
  /** How far a technician was from the customer's pin. */
  distances: 365 * DAY,
  staffActions: 3 * 365 * DAY,
  /** From the moment the sign-in expired (90 days after the last use): it holds the IP address and browser. */
  sessions: 0,
  /** `rate_limit`: its keys hold mobile numbers, e-mails and IP addresses. The longest window is a day. */
  counters: DAY,
} as const;

type Kind = keyof typeof KEEP_MS;
/** How many of each are gone. */
export type Retention = Record<Kind, number>;

/** Every step has its own time, so a slow one doesn't use up the others' (six steps, 120 s per request). */
export const RETENTION_STEP_MS = 15_000;
const BATCH = 1000;

/** On `clock`: a step starts nothing new after `stopAt`. */
type Time = { stopAt: number; clock: () => number };
type Step = (cutoff: Date, time: Time) => Promise<number>;

const STEPS: Record<Kind, Step> = {
  bookingPhotos: deleteBookingPhotos,
  statistics: (cutoff, time) =>
    inBatches(time, async () => {
      const [gone] = await requireDb().delete(analyticsEvents).where(lte(analyticsEvents.createdAt, cutoff)).orderBy(asc(analyticsEvents.createdAt)).limit(BATCH);
      return gone.affectedRows;
    }),
  distances: eraseDistances,
  staffActions: (cutoff, time) =>
    inBatches(time, async () => {
      const [gone] = await requireDb().delete(adminAuditLog).where(lte(adminAuditLog.createdAt, cutoff)).orderBy(asc(adminAuditLog.createdAt)).limit(BATCH);
      return gone.affectedRows;
    }),
  sessions: (cutoff, time) =>
    byId(
      time,
      () => requireDb().select({ id: session.id }).from(session).where(lte(session.expiresAt, cutoff)).orderBy(asc(session.id)).limit(BATCH),
      (ids) => requireDb().delete(session).where(inArray(session.id, ids)),
    ),
  counters: (cutoff, time) => {
    const old = lte(rateLimit.lastRequest, cutoff.getTime());
    return byId(
      time,
      () => requireDb().select({ id: rateLimit.id }).from(rateLimit).where(old).orderBy(asc(rateLimit.id)).limit(BATCH),
      // Asked again: a new window may have begun on the row meanwhile.
      (ids) => requireDb().delete(rateLimit).where(and(inArray(rateLimit.id, ids), old)),
    );
  },
};

type Options = { now?: Date; budgetMs?: number; clock?: () => number };

/** One step after the other. One that fails is logged and the others go on; the job then ends with its error. */
export async function deleteOldData({ now = new Date(), budgetMs = RETENTION_STEP_MS, clock = Date.now }: Options = {}): Promise<Retention> {
  const done: Retention = { bookingPhotos: 0, statistics: 0, distances: 0, staffActions: 0, sessions: 0, counters: 0 };
  const errors: unknown[] = [];
  for (const kind of Object.keys(done) as Kind[]) {
    try {
      done[kind] = await STEPS[kind](new Date(now.getTime() - KEEP_MS[kind]), { stopAt: clock() + budgetMs, clock });
    } catch (error) {
      console.error(`[data-retention] ${kind} failed`, error instanceof Error ? error.message : error);
      errors.push(error);
    }
  }
  if (errors.length > 0) throw errors[0];
  return done;
}

/** Small batches hold their locks only for a moment; what doesn't fit in the time waits for the next run. */
async function inBatches({ stopAt, clock }: Time, batch: () => Promise<number>): Promise<number> {
  let total = 0;
  let n = BATCH;
  while (n === BATCH && clock() < stopAt) {
    n = await batch();
    total += n;
  }
  return total;
}

/**
 * For a table without an index on its time: the rows are looked up first, without locks, and then
 * changed by id. (A DELETE by time would lock every row it reads, also those in use.)
 */
function byId<Id>(time: Time, find: () => Promise<{ id: Id }[]>, change: (ids: Id[]) => Promise<unknown>): Promise<number> {
  return inBatches(time, async () => {
    const ids = (await find()).map((row) => row.id);
    if (ids.length > 0) await change(ids);
    return ids.length;
  });
}

async function deleteBookingPhotos(endedBy: Date, time: Time): Promise<number> {
  const photos = requireDb().select({ one: sql`1` }).from(bookingPhotos).where(eq(bookingPhotos.bookingId, bookings.id));
  let gone = 0;
  await cleanEndedBookings({ job: "data-retention", endedBy, has: exists(photos), ...time }, async (id) => {
    // The files first: if this stops half-way, the rows are still there and the next run comes back.
    await removeStoredDir(`booking-photos/${id}`);
    gone += await withTxRetry(() =>
      requireDb().transaction(async (tx) => {
        await tx.select({ id: bookings.id }).from(bookings).where(eq(bookings.id, id)).for("update");
        const rows = await tx.select({ fileId: bookingPhotos.fileId }).from(bookingPhotos).where(eq(bookingPhotos.bookingId, id));
        if (rows.length === 0) return 0; // another run was here in between
        await tx.delete(bookingPhotos).where(eq(bookingPhotos.bookingId, id));
        await tx.delete(files).where(
          inArray(
            files.id,
            rows.map((r) => r.fileId),
          ),
        );
        return rows.length;
      }),
    );
  });
  return gone;
}

/**
 * The offer and the event stay with the booking, only the distance goes; an offer's notice ("… 2.3 km
 * away … Answer within 45 seconds") goes whole.
 */
async function eraseDistances(cutoff: Date, time: Time): Promise<number> {
  const db = requireDb();
  const events = await byId(
    time,
    () =>
      db
        .select({ id: bookingEvents.id })
        .from(bookingEvents)
        .where(and(lte(bookingEvents.createdAt, cutoff), sql`JSON_CONTAINS_PATH(${bookingEvents.payload}, 'one', '$.distanceM')`))
        .orderBy(asc(bookingEvents.id))
        .limit(BATCH),
    (ids) => db.update(bookingEvents).set({ payload: sql`JSON_REMOVE(${bookingEvents.payload}, '$.distanceM')` }).where(inArray(bookingEvents.id, ids)),
  );
  const offers = await byId(
    time,
    () =>
      db
        .select({ id: bookingOffers.id })
        .from(bookingOffers)
        .where(and(lte(bookingOffers.offeredAt, cutoff), isNotNull(bookingOffers.distanceM)))
        .orderBy(asc(bookingOffers.id))
        .limit(BATCH),
    (ids) => db.update(bookingOffers).set({ distanceM: null }).where(inArray(bookingOffers.id, ids)),
  );
  const notices = await byId(
    time,
    () =>
      db
        .select({ id: notifications.id })
        .from(notifications)
        .where(and(eq(notifications.type, "offer_sent"), lte(notifications.createdAt, cutoff)))
        .orderBy(asc(notifications.id))
        .limit(BATCH),
    (ids) => db.delete(notifications).where(inArray(notifications.id, ids)),
  );
  return events + offers + notices;
}
