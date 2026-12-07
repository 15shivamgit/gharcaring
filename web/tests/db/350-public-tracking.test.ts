import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { eq, like } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { bookingLiveLocation, bookingOtps, bookings, profiles, rateLimit } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { trackBooking } from "@/lib/data/public-tracking";
import { TRACK_WINDOW_MS } from "@/lib/tracking/public";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P6-T11 (FR-C-27): the booking ID and the phone number must both match; the answer holds only
// status, day + slot, the technician's first name and an ETA band; wrong tries are limited to 5
// per 15 min per IP and per booking ID, in MySQL.

const db = requireDb();
const users: string[] = [];
const PIN = { lat: 25.31, lng: 86.14 };
const KM = 1 / 111.045;
const DAY = addDays(todayIST(), 1);
let seq = 90_000 + Math.floor(Math.random() * 9_000);

let acId: string;
let fee: number;
let c: Actor & { phone: string };
let m: Actor & { phone: string };
let other: Actor & { phone: string };

const ten = (e164: string) => e164.slice(3);

async function bookingAt(status: BookingStatus, { mechanicId = null as string | null, pinned = true } = {}) {
  const id = uuidv7();
  const code = `GC9912-${String(++seq).padStart(5, "0")}`;
  await db.insert(bookings).values({
    id,
    code,
    customerId: c.userId,
    mechanicId,
    categoryId: acId,
    status,
    addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city: "Begusarai", pincode: "851134" },
    lat: pinned ? PIN.lat : null,
    lng: pinned ? PIN.lng : null,
    scheduledDate: DAY,
    timeSlot: "12_15",
    issueTags: ["Not cooling"],
    inspectionFeePaise: fee,
    totalDuePaise: fee,
    createdBy: c.userId,
    flags: [],
  });
  await db.insert(bookingOtps).values({ bookingId: id, otp: "4826" });
  return { id, code };
}

async function rejects(work: Promise<unknown>, code: ErrorCode, message?: string) {
  const error = await work.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  if (message) expect((error as AppError).message).toBe(message);
}

let ipN = 0;
const freshIp = () => `203.0.113.${++ipN}`;

beforeAll(async () => {
  await seedCatalog(db);
  const ac = (await getActiveCategoryBySlug("ac-repair"))!;
  acId = ac.id;
  fee = ac.inspectionFeePaise;
  c = await createTestUser("customer");
  m = await createTestMechanic("approved", [acId]);
  other = await createTestUser("customer");
  users.push(c.userId, m.userId, other.userId);
  await db.update(profiles).set({ fullName: "Raju Kumar Sharma" }).where(eq(profiles.id, m.userId));
});

afterEach(async () => {
  await db.delete(rateLimit).where(like(rateLimit.key, "track:%"));
});

afterAll(async () => {
  await deleteTestUsers(users);
  await closeDb();
});

describe("the right booking ID + phone number", () => {
  it("only the status, day + slot, the technician's first name — never the address, code or number", async () => {
    const { id, code } = await bookingAt("assigned", { mechanicId: m.userId });
    const result = await trackBooking({ code: code.toLowerCase(), phone: ten(c.phone) }, { ip: freshIp() });
    expect(result).toEqual({ code, status: "assigned", date: DAY, slot: "12_15", technician: "Raju", eta: null });
    expect(JSON.stringify(result)).not.toMatch(/Ward 7|Ulao|4826|851134/);
    expect(JSON.stringify(result)).not.toContain(ten(m.phone));
    expect(JSON.stringify(result)).not.toContain(id);
  });

  it("the phone in any common form (+91, 0, spaces)", async () => {
    const { code } = await bookingAt("pending");
    const ip = freshIp();
    for (const phone of [c.phone, `0${ten(c.phone)}`, `${ten(c.phone).slice(0, 5)} ${ten(c.phone).slice(5)}`]) {
      expect((await trackBooking({ code, phone }, { ip })).technician).toBeNull();
    }
  });

  it("on the way with a fresh point: an ETA band; stale or no home pin: none", async () => {
    const { id, code } = await bookingAt("on_the_way", { mechanicId: m.userId });
    const now = new Date();
    await db.insert(bookingLiveLocation).values({ bookingId: id, lat: PIN.lat - 3 * KM, lng: PIN.lng, updatedAt: new Date(now.getTime() - 20_000) });
    expect((await trackBooking({ code, phone: c.phone }, { ip: freshIp(), now })).eta).toEqual({ kind: "band", from: 10, to: 15 });
    await db.update(bookingLiveLocation).set({ updatedAt: new Date(now.getTime() - 6 * 60_000) }).where(eq(bookingLiveLocation.bookingId, id));
    expect((await trackBooking({ code, phone: c.phone }, { ip: freshIp(), now })).eta).toBeNull();

    const unpinned = await bookingAt("on_the_way", { mechanicId: m.userId, pinned: false });
    await db.insert(bookingLiveLocation).values({ bookingId: unpinned.id, lat: PIN.lat, lng: PIN.lng, updatedAt: now });
    expect((await trackBooking({ code: unpinned.code, phone: c.phone }, { ip: freshIp(), now })).eta).toBeNull();
    await db.delete(bookingLiveLocation).where(eq(bookingLiveLocation.bookingId, id));
    await db.delete(bookingLiveLocation).where(eq(bookingLiveLocation.bookingId, unpinned.id));
  });
});

describe("a wrong pair: one generic answer", () => {
  it("someone else's phone and an ID that doesn't exist answer the same", async () => {
    const { code } = await bookingAt("pending");
    await rejects(trackBooking({ code, phone: other.phone }, { ip: freshIp() }), "NOT_FOUND");
    await rejects(trackBooking({ code: "GC9912-00000", phone: c.phone }, { ip: freshIp() }), "NOT_FOUND");
  });

  it("not an ID or a phone number at all: VALIDATION, and it doesn't count", async () => {
    const ip = freshIp();
    for (let i = 0; i < 7; i++) await rejects(trackBooking({ code: "hello", phone: c.phone }, { ip }), "VALIDATION", "code");
    await rejects(trackBooking({ code: "GC9912-00001", phone: "12345" }, { ip }), "VALIDATION", "phone");
    const { code } = await bookingAt("pending");
    expect((await trackBooking({ code, phone: c.phone }, { ip })).code).toBe(code);
  });
});

describe("rate limit: 5 wrong tries / 15 min, per IP and per booking ID", () => {
  it("per IP: the 6th wrong try is refused — and so is a right one, until the window ends", async () => {
    const { code } = await bookingAt("pending");
    const ip = freshIp();
    const now = new Date();
    for (let i = 0; i < 5; i++) await rejects(trackBooking({ code: `GC9912-0000${i + 1}`, phone: c.phone }, { ip, now }), "NOT_FOUND");
    await rejects(trackBooking({ code: "GC9912-00009", phone: c.phone }, { ip, now }), "RATE_LIMITED");
    await rejects(trackBooking({ code, phone: c.phone }, { ip, now }), "RATE_LIMITED");
    // Another IP is fine; after 15 min this one is too.
    expect((await trackBooking({ code, phone: c.phone }, { ip: freshIp(), now })).code).toBe(code);
    expect((await trackBooking({ code, phone: c.phone }, { ip, now: new Date(now.getTime() + TRACK_WINDOW_MS + 1) })).code).toBe(code);
  });

  it("per booking ID: guessing its phone from many IPs stops after 5", async () => {
    const { code } = await bookingAt("pending");
    const wrong = (i: number) => `9${String(100000000 + i)}`;
    for (let i = 0; i < 5; i++) await rejects(trackBooking({ code, phone: wrong(i) }, { ip: freshIp() }), "NOT_FOUND");
    await rejects(trackBooking({ code, phone: wrong(9) }, { ip: freshIp() }), "RATE_LIMITED");
    await rejects(trackBooking({ code, phone: c.phone }, { ip: freshIp() }), "RATE_LIMITED");
  });

  it("right answers don't count: checking again and again never locks the customer out", async () => {
    const { code } = await bookingAt("pending");
    const ip = freshIp();
    for (let i = 0; i < 12; i++) await trackBooking({ code, phone: c.phone }, { ip });
    await rejects(trackBooking({ code, phone: other.phone }, { ip }), "NOT_FOUND");
    const [row] = await db.select().from(rateLimit).where(eq(rateLimit.key, `track:ip:${ip}`));
    expect(row!.count).toBe(1);
  });

  it("parallel wrong tries can't all slip under the limit", async () => {
    const ip = freshIp();
    const results = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => trackBooking({ code: `GC9912-${String(10 + i).padStart(5, "0")}`, phone: c.phone }, { ip })));
    const codes = results.map((r) => (r.status === "rejected" ? (r.reason as AppError).code : "ok"));
    expect(codes.filter((x) => x === "NOT_FOUND")).toHaveLength(5);
    expect(codes.filter((x) => x === "RATE_LIMITED")).toHaveLength(7);
  });
});
