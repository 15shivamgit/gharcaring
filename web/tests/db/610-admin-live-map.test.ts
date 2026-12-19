import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { bookings, mechanicLocations, mechanics, profiles } from "@/lib/db/schema";
import type { BookingStatus, TimeSlot } from "@/lib/db/schema/enums";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getLiveMap } from "@/lib/data/admin-live-map";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// P5-T07 (07 §8): what the admin live map shows — unfinished pinned bookings (waiting first), the
// unpinned count, and approved technicians online or on a job with a fresh location — in scope.

const db = requireDb();
const created: string[] = [];
const NOW = new Date("2026-12-19T06:00:00.000Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000);
/** A city no other test uses, so the shared database's other rows stay out. */
const CITY = `Livemap${Date.now().toString(36)}`;
const PIN = { lat: 25.4182, lng: 86.1272 };

let acId: string;
let c: Actor;
let admin: Actor;
const tech = {} as Record<"online" | "busy" | "stale" | "elsewhere" | "pending" | "off", Actor>;

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function book(status: BookingStatus, { pin = true, mechanicId = null as string | null, date = "2026-12-19", slot = "09_12" as TimeSlot } = {}) {
  const id = uuidv7();
  const code = `T${id.replace(/-/g, "").slice(-12)}`;
  await db.insert(bookings).values({
    id,
    code,
    customerId: c.userId,
    mechanicId,
    categoryId: acId,
    status,
    addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city: CITY, pincode: "851134" },
    ...(pin ? PIN : {}),
    scheduledDate: date,
    timeSlot: slot,
    issueTags: [],
    inspectionFeePaise: 19900,
    totalDuePaise: 19900,
    createdBy: c.userId,
    flags: [],
  });
  return code;
}

type TechOptions = { status?: "approved" | "pending_review"; online?: boolean; baseCity?: string | null; locatedMinAgo?: number | null };

async function technician(name: string, { status = "approved", online = true, baseCity = CITY, locatedMinAgo = 2 }: TechOptions = {}) {
  const m = await createTestMechanic(status);
  created.push(m.userId);
  await db.update(profiles).set({ fullName: name }).where(eq(profiles.id, m.userId));
  await db.update(mechanics).set({ isOnline: online, baseCity }).where(eq(mechanics.id, m.userId));
  if (locatedMinAgo !== null) await db.insert(mechanicLocations).values({ mechanicId: m.userId, lat: 25.41, lng: 86.12, updatedAt: ago(locatedMinAgo) });
  return m;
}

const codes = {} as Record<"inRepair" | "travelling" | "assignedLate" | "assignedEarly" | "waiting" | "unpinned" | "done" | "cancelled", string>;
const mine = <T extends { id: string }>(rows: T[]) => rows.filter((x) => Object.values(tech).some((m) => m.userId === x.id));

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  c = await createTestUser("customer");
  admin = await createTestUser("admin");
  created.push(c.userId, admin.userId);
  tech.online = await technician("Asha Online");
  tech.busy = await technician("Bablu Busy", { online: false });
  tech.stale = await technician("Chandan Stale", { locatedMinAgo: 25 });
  tech.elsewhere = await technician("Dinesh Patna", { baseCity: "Patna" });
  tech.pending = await technician("Eshan Pending", { status: "pending_review" });
  tech.off = await technician("Farah Off", { online: false });

  codes.inRepair = await book("in_repair", { mechanicId: tech.online.userId, date: "2026-12-18" });
  codes.travelling = await book("on_the_way", { mechanicId: tech.busy.userId });
  codes.assignedLate = await book("assigned", { mechanicId: tech.online.userId, slot: "15_18" });
  codes.assignedEarly = await book("assigned", { mechanicId: tech.online.userId, slot: "09_12" });
  codes.waiting = await book("pending", { date: "2026-12-20" });
  codes.unpinned = await book("pending", { pin: false });
  codes.done = await book("completed", { mechanicId: tech.online.userId });
  codes.cancelled = await book("cancelled");
});

afterAll(async () => {
  await deleteTestUsers(created); // their bookings and locations go too
  await closeDb();
});

describe("getLiveMap", () => {
  it("unfinished pinned bookings in the city, waiting first then by day and slot; finished ones and pinless ones aren't drawn", async () => {
    const map = await getLiveMap(admin, { now: NOW, city: CITY });
    expect(map.bookings.map((b) => b.code)).toEqual([codes.waiting, codes.assignedEarly, codes.assignedLate, codes.travelling, codes.inRepair]);
    expect(map.unpinned).toBe(1);
    expect(map.serverTime).toBe(NOW.toISOString());
    expect(map.bookings[0]).toEqual({
      id: expect.any(String),
      code: codes.waiting,
      status: "pending",
      lat: PIN.lat,
      lng: PIN.lng,
      city: CITY,
      serviceEn: "AC Repair",
      serviceHi: expect.any(String),
      scheduledDate: "2026-12-20",
      timeSlot: "09_12",
      technician: null,
    });
    expect(map.bookings.find((b) => b.code === codes.travelling)!.technician).toBe("Bablu Busy");
  });

  it("technicians: approved, online or on a job, with a location under 20 min old, in the city (or no base city)", async () => {
    const map = await getLiveMap(admin, { now: NOW, city: CITY });
    expect(mine(map.technicians)).toEqual([
      { id: tech.online.userId, name: "Asha Online", kind: "job", lat: 25.41, lng: 86.12, locatedAt: ago(2).toISOString() }, // in repair: on a job
      { id: tech.busy.userId, name: "Bablu Busy", kind: "job", lat: 25.41, lng: 86.12, locatedAt: ago(2).toISOString() },
    ]);
    // Once the repair is done, only assigned jobs are left: that's online, not on a job.
    await db.update(bookings).set({ status: "completed" }).where(eq(bookings.code, codes.inRepair));
    try {
      const later = await getLiveMap(admin, { now: NOW, city: CITY });
      expect(mine(later.technicians).find((m) => m.id === tech.online.userId)!.kind).toBe("online");
    } finally {
      await db.update(bookings).set({ status: "in_repair" }).where(eq(bookings.code, codes.inRepair));
    }
  });

  it("the status filter narrows the bookings (and the unpinned count), not the technicians", async () => {
    const travelling = await getLiveMap(admin, { now: NOW, city: CITY, status: "travelling" });
    expect(travelling.bookings.map((b) => b.code)).toEqual([codes.travelling]);
    expect(travelling.unpinned).toBe(0);
    expect(mine(travelling.technicians)).toHaveLength(2);
    const waiting = await getLiveMap(admin, { now: NOW, city: CITY, status: "waiting" });
    expect(waiting.bookings.map((b) => b.code)).toEqual([codes.waiting]);
    expect(waiting.unpinned).toBe(1);
  });

  it("staff see only their cities (a city outside them is ignored); without booking.assign: forbidden", async () => {
    const patnaAgent = await createTestStaff("ops_agent", ["Patna"]);
    const cityAgent = await createTestStaff("ops_agent", [CITY]);
    const finance = await createTestStaff("finance", [CITY]);
    created.push(patnaAgent.userId, cityAgent.userId, finance.userId);

    const outside = await getLiveMap(patnaAgent, { now: NOW, city: CITY });
    expect(outside.bookings.filter((b) => b.city === CITY)).toEqual([]);
    expect(mine(outside.technicians).map((m) => m.name)).toEqual(["Dinesh Patna"]);

    const inside = await getLiveMap(cityAgent, { now: NOW });
    expect(inside.bookings.map((b) => b.code)).toEqual([codes.waiting, codes.assignedEarly, codes.assignedLate, codes.travelling, codes.inRepair]);
    expect(mine(inside.technicians).map((m) => m.name)).toEqual(["Asha Online", "Bablu Busy"]);

    await rejects(getLiveMap(finance, { now: NOW }), "FORBIDDEN");
    await rejects(getLiveMap(c, { now: NOW }), "FORBIDDEN");
    await rejects(getLiveMap(tech.online, { now: NOW }), "FORBIDDEN");
  });
});
