import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readdir } from "node:fs/promises";
import { asc, eq, inArray, like } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { adminAuditLog, analyticsEvents, bookingEvents, bookingOffers, bookingPhotos, bookings, files, notifications, rateLimit, session } from "@/lib/db/schema";
import { assertOtpSendAllowed } from "@/lib/auth/otp-limit";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { getBookingForAdmin, getBookingForCustomer } from "@/lib/data/bookings";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getFileForRead } from "@/lib/data/files";
import { absolutePath } from "@/lib/files/storage";
import { addProblemPhotos } from "@/lib/services/booking-photos";
import { deleteOldData, KEEP_MS } from "@/lib/services/retention";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers, randomPhone } from "./helpers";

// P8-T19 (03 §7, guides/05 §6): the daily job that deletes what the privacy policy says we keep only for a while.

/** One booking whose photos can't be deleted (a full or read-only disk). */
const disk = vi.hoisted(() => ({ broken: "" }));
vi.mock("@/lib/files/storage", async (original) => {
  const real = await original<typeof import("@/lib/files/storage")>();
  return { ...real, removeStoredDir: (dir: string) => (dir === disk.broken ? Promise.reject(new Error("disk")) : real.removeStoredDir(dir)) };
});

const db = requireDb();
const users: string[] = [];
const NOW = new Date();
const HOUR = 60 * 60_000;
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const ANON = `retention-${uuidv7().slice(-12)}-`;
const NOTHING = { bookingPhotos: 0, statistics: 0, distances: 0, staffActions: 0, sessions: 0, counters: 0 };
/** Two numbers that asked for a sign-in code: a day ago, and an hour later. */
const [ASKED_BEFORE, ASKED_LATER] = [randomPhone(), randomPhone()];
const counterKeys = (phone: string) => ["h", "d"].map((window) => `otp:phone:${window}:${phone}`);

let acId: string;
let c: Actor;
let m: Actor;
let owner: Actor;

/** A WebP as far as the server looks. */
const webp = () => {
  const b = new Uint8Array(64);
  b.set([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBP")]);
  return b;
};

/** An assigned booking; with `photos`, that many on disk and in the database. */
async function booking(photos = 0) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `T${id.replace(/-/g, "").slice(-12)}`,
    customerId: c.userId,
    mechanicId: m.userId,
    categoryId: acId,
    status: "assigned",
    addressSnapshot: { label: "Home", line1: "Ward 3", area: "Ward 3", landmark: null, city: "Begusarai", pincode: "851101" },
    scheduledDate: addDays(todayIST(), 1),
    timeSlot: "12_15",
    issueTags: ["Not cooling"],
    inspectionFeePaise: 19900,
    totalDuePaise: 19900,
    createdBy: c.userId,
    flags: [],
  });
  if (photos > 0) await addProblemPhotos(c, id, Array.from({ length: photos }, webp));
  return id;
}

/** A booking with photos that ended `ms` ago. */
async function ended(status: "completed" | "cancelled", ms: number, photos = 1) {
  const id = await booking(photos);
  await db
    .update(bookings)
    .set(status === "completed" ? { status, completedAt: ago(ms) } : { status, cancelledAt: ago(ms) })
    .where(eq(bookings.id, id));
  return id;
}

const onDisk = async (id: string) => (await readdir(absolutePath(`booking-photos/${id}`)).catch(() => [])).length;
const photosOf = (id: string) => db.select().from(bookingPhotos).where(eq(bookingPhotos.bookingId, id));
const filesOf = (id: string) => db.select({ id: files.id }).from(files).where(like(files.path, `booking-photos/${id}/%`));
const statistic = (name: string, createdAt: Date) => ({ anonId: `${ANON}${name}`, event: "page_view", props: { path: "/en" }, createdAt });
const statisticsLeft = async () =>
  (await db.select({ anonId: analyticsEvents.anonId }).from(analyticsEvents).where(like(analyticsEvents.anonId, `${ANON}%`)).orderBy(asc(analyticsEvents.id))).map((e) => e.anonId.slice(ANON.length));

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  c = await createTestUser("customer");
  m = await createTestMechanic("approved", [acId]);
  owner = await createTestUser("admin");
  users.push(c.userId, m.userId, owner.userId);
});

beforeEach(async () => {
  disk.broken = "";
  await deleteOldData({ now: NOW }); // whatever an interrupted run left
});

afterAll(async () => {
  await db.delete(analyticsEvents).where(like(analyticsEvents.anonId, `${ANON}%`));
  await db.delete(rateLimit).where(inArray(rateLimit.key, [...counterKeys(ASKED_BEFORE), ...counterKeys(ASKED_LATER)]));
  await deleteTestUsers(users);
  await closeDb();
});

describe("cron data-retention", () => {
  it("booking photos go 90 days after the booking was completed or cancelled: files and rows", async () => {
    const done = await ended("completed", KEEP_MS.bookingPhotos, 2);
    const cancelled = await ended("cancelled", KEEP_MS.bookingPhotos + HOUR);
    const recent = await ended("completed", KEEP_MS.bookingPhotos - HOUR);
    const running = await booking(1);
    const [photo] = await photosOf(done);
    expect(await onDisk(done)).toBe(2);
    expect((await getFileForRead(c, photo!.fileId)).id).toBe(photo!.fileId);

    expect(await deleteOldData({ now: NOW })).toEqual({ ...NOTHING, bookingPhotos: 3 });
    for (const id of [done, cancelled]) {
      expect(await onDisk(id)).toBe(0);
      expect(await photosOf(id)).toEqual([]);
      expect(await filesOf(id)).toEqual([]);
    }
    for (const id of [recent, running]) {
      expect(await onDisk(id)).toBe(1);
      expect(await photosOf(id)).toHaveLength(1);
    }
    await expect(getFileForRead(c, photo!.fileId)).rejects.toSatisfy((e) => e instanceof AppError && e.code === "NOT_FOUND");
    expect((await getBookingForCustomer(c, done)).photos).toEqual([]);
    // Staff still see that there were some: the page tells them why they are gone.
    const seen = await getBookingForAdmin(owner, done);
    expect(seen.photos).toEqual([]);
    expect(seen.events.map((e) => e.event)).toContain("photos_added");
    expect(await deleteOldData({ now: NOW })).toEqual(NOTHING);
  });

  it("visit statistics go after 180 days, also when there are more than one batch", async () => {
    await db.insert(analyticsEvents).values([...Array.from({ length: 1001 }, () => statistic("old", ago(KEEP_MS.statistics))), statistic("newer", ago(KEEP_MS.statistics - HOUR)), statistic("today", NOW)]);
    expect(await deleteOldData({ now: NOW })).toEqual({ ...NOTHING, statistics: 1001 });
    expect(await statisticsLeft()).toEqual(["newer", "today"]);
  });

  it("distances from the pin go after 1 year: the event and the offer stay without it, the offer's notice goes", async () => {
    const id = await booking();
    const old = ago(KEEP_MS.distances);
    const newer = ago(KEEP_MS.distances - HOUR);
    const event = (name: string, payload: Record<string, unknown> | null, createdAt: Date) => ({ bookingId: id, actorType: "mechanic" as const, actorId: m.userId, event: name, payload, createdAt });
    await db
      .insert(bookingEvents)
      .values([
        event("offer_sent", { offerId: "o1", mechanicId: m.userId, distanceM: 2400, score: 0.7 }, old),
        event("arrived", { distanceM: 850 }, old),
        event("flagged", { flag: "location_mismatch", distanceM: 850 }, old),
        event("arrived", { distanceM: null }, old),
        event("note", { text: "Called" }, old),
        event("estimate_approved", null, old),
        event("arrived", { distanceM: 40 }, newer),
      ]);
    const offer = (createdAt: Date) => ({ id: uuidv7(), bookingId: id, mechanicId: m.userId, status: "rejected" as const, distanceM: 2400, offeredAt: createdAt, expiresAt: createdAt });
    await db.insert(bookingOffers).values([offer(old), offer(newer)]);
    const notice = (type: string, createdAt: Date) => ({ id: uuidv7(), userId: m.userId, bookingId: id, type, titleKey: "t", bodyKey: "b", params: { distance: "2.4 km" }, createdAt });
    const [oldOffer, newOffer, oldJob] = [notice("offer_sent", old), notice("offer_sent", newer), notice("job_assigned", old)];
    await db.insert(notifications).values([oldOffer, newOffer, oldJob]);

    expect(await deleteOldData({ now: NOW })).toEqual({ ...NOTHING, distances: 6 });
    const events = await db.select({ event: bookingEvents.event, payload: bookingEvents.payload }).from(bookingEvents).where(eq(bookingEvents.bookingId, id)).orderBy(asc(bookingEvents.id));
    expect(events).toEqual([
      { event: "offer_sent", payload: { offerId: "o1", mechanicId: m.userId, score: 0.7 } },
      { event: "arrived", payload: {} },
      { event: "flagged", payload: { flag: "location_mismatch" } },
      { event: "arrived", payload: {} },
      { event: "note", payload: { text: "Called" } },
      { event: "estimate_approved", payload: null },
      { event: "arrived", payload: { distanceM: 40 } },
    ]);
    const offers = await db.select({ distanceM: bookingOffers.distanceM, status: bookingOffers.status }).from(bookingOffers).where(eq(bookingOffers.bookingId, id)).orderBy(asc(bookingOffers.offeredAt));
    expect(offers).toEqual([
      { distanceM: null, status: "rejected" },
      { distanceM: 2400, status: "rejected" },
    ]);
    const notices = await db.select({ id: notifications.id }).from(notifications).where(eq(notifications.bookingId, id));
    expect(notices.map((n) => n.id).sort()).toEqual([newOffer.id, oldJob.id].sort());
    expect(await deleteOldData({ now: NOW })).toEqual(NOTHING);
  });

  it("the record of staff actions goes after 3 years", async () => {
    const action = (name: string, createdAt: Date) => ({ adminId: owner.userId, action: name, targetTable: "bookings", targetId: uuidv7(), payload: {}, createdAt });
    await db.insert(adminAuditLog).values([action("old", ago(KEEP_MS.staffActions)), action("newer", ago(KEEP_MS.staffActions - HOUR)), action("today", NOW)]);
    expect(await deleteOldData({ now: NOW })).toEqual({ ...NOTHING, staffActions: 1 });
    const left = await db.select({ action: adminAuditLog.action }).from(adminAuditLog).where(eq(adminAuditLog.adminId, owner.userId)).orderBy(asc(adminAuditLog.id));
    expect(left.map((a) => a.action)).toEqual(["newer", "today"]);
  });

  it("a sign-in goes when it has expired (its IP address and browser with it)", async () => {
    const signIn = (name: string, expiresAt: Date) => ({ id: uuidv7(), userId: c.userId, token: `${ANON}${name}`, expiresAt, ipAddress: "203.0.113.7", userAgent: "test" });
    await db.insert(session).values([signIn("expired", NOW), signIn("in-use", new Date(NOW.getTime() + HOUR))]);
    expect(await deleteOldData({ now: NOW })).toEqual({ ...NOTHING, sessions: 1 });
    const left = await db.select({ token: session.token }).from(session).where(eq(session.userId, c.userId));
    expect(left).toEqual([{ token: `${ANON}in-use` }]);
  });

  it("a request counter goes after a day, and with it the mobile number in its key", async () => {
    await assertOtpSendAllowed(ASKED_BEFORE, ago(KEEP_MS.counters).getTime());
    await assertOtpSendAllowed(ASKED_LATER, ago(KEEP_MS.counters - HOUR).getTime());
    expect(await deleteOldData({ now: NOW })).toEqual({ ...NOTHING, counters: 2 }); // its hour and its day
    const keysWith = async (phone: string) => (await db.select({ key: rateLimit.key }).from(rateLimit).where(like(rateLimit.key, `%${phone}`))).map((r) => r.key).sort();
    expect(await keysWith(ASKED_BEFORE)).toEqual([]);
    expect(await keysWith(ASKED_LATER)).toEqual(counterKeys(ASKED_LATER).sort());
  });

  it("a booking that fails doesn't stop the other bookings or steps; the job ends in error and the next run catches up", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const first = await ended("completed", KEEP_MS.bookingPhotos + HOUR);
    const second = await ended("cancelled", KEEP_MS.bookingPhotos + HOUR);
    await db.insert(analyticsEvents).values(statistic("late", ago(KEEP_MS.statistics + HOUR)));
    disk.broken = `booking-photos/${first}`;
    await expect(deleteOldData({ now: NOW })).rejects.toThrow("disk");
    expect(quiet.mock.calls).toEqual([
      ["[data-retention] booking failed", first, "disk"],
      ["[data-retention] bookingPhotos failed", "disk"],
    ]);
    quiet.mockRestore();
    // The rows of the first are still there, so its files are not forgotten.
    expect(await photosOf(first)).toHaveLength(1);
    expect(await onDisk(first)).toBe(1);
    expect(await photosOf(second)).toEqual([]);
    expect(await statisticsLeft()).not.toContain("late");
    disk.broken = "";
    expect(await deleteOldData({ now: NOW })).toEqual({ ...NOTHING, bookingPhotos: 1 });
  });

  it("each step stops at its own time; the next run goes on", async () => {
    for (let i = 0; i < 3; i++) await ended("completed", KEEP_MS.bookingPhotos + HOUR);
    await db.insert(analyticsEvents).values(statistic("late", ago(KEEP_MS.statistics + HOUR)));
    let tick = 0;
    // The photos use up their time after one booking; the statistics still get theirs.
    expect(await deleteOldData({ now: NOW, budgetMs: 2, clock: () => tick++ })).toEqual({ ...NOTHING, bookingPhotos: 1, statistics: 1 });
    expect(await deleteOldData({ now: NOW })).toEqual({ ...NOTHING, bookingPhotos: 2 });
  });
});
