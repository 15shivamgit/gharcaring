import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { bookingOtps, bookings } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { todayIST } from "@/lib/utils/dates";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import {
  getBookingForAdmin,
  getBookingForCustomer,
  getBookingForMechanic,
  getBookingStatus,
  getEstimateBuilder,
  getPartnerHome,
  listAssignedBookings,
  listBookingsForAdmin,
  listPartnerJobs,
} from "@/lib/data/bookings";
import { getMechanicPublic } from "@/lib/data/mechanics";
import { verifyStartOtp } from "@/lib/services/jobs";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P3-T11 (FR-C-12/13, 06 §5, NFR-S-05): the start OTP reaches the booking's customer only — from
// `assigned` until the job starts — and no mechanic-facing read or service result carries it. The
// technician's number reaches the customer only inside the NFR-S-05 window.

const db = requireDb();
const created: string[] = [];
const TODAY = todayIST();
/** Starts with 0, so no number in a result can stringify to it by chance. */
const OTP = "0583";
const BEFORE_START: readonly BookingStatus[] = ["assigned", "on_the_way", "arrived"];
const ON_JOB: readonly BookingStatus[] = ["assigned", "on_the_way", "arrived", "inspecting", "estimate_sent", "in_repair"];

let acId: string;
let m: Actor & { phone: string };
let c: Actor;
let otherCustomer: Actor;
let admin: Actor;

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function bookingAt(status: BookingStatus, { completedAt = null as Date | null } = {}) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `T${id.replace(/-/g, "").slice(-12)}`,
    customerId: c.userId,
    mechanicId: status === "pending" ? null : m.userId,
    categoryId: acId,
    status,
    addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city: "Begusarai", pincode: "851134" },
    scheduledDate: TODAY,
    timeSlot: "15_18",
    issueTags: ["Not cooling"],
    inspectionFeePaise: 19900,
    totalDuePaise: 19900,
    completedAt,
    createdBy: c.userId,
    flags: [],
  });
  await db.insert(bookingOtps).values({ bookingId: id, otp: OTP });
  return id;
}

/** Every place in `value` that holds the code, or a key that sounds like it ("otp", "startOtp"…). */
function otpLeaks(value: unknown, path = "$"): string[] {
  if (value === null || value === undefined || value instanceof Date) return [];
  if (typeof value === "string" || typeof value === "number") return String(value) === OTP ? [path] : [];
  if (Array.isArray(value)) return value.flatMap((v, i) => otpLeaks(v, `${path}[${i}]`));
  if (typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => (/otp/i.test(k) ? [`${path}.${k}`] : otpLeaks(v, `${path}.${k}`)));
  }
  return [];
}

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  m = await createTestMechanic("approved", [acId]);
  c = await createTestUser("customer");
  otherCustomer = await createTestUser("customer");
  admin = await createTestUser("admin");
  created.push(m.userId, c.userId, otherCustomer.userId, admin.userId);
});

afterAll(async () => {
  await deleteTestUsers(created);
  await closeDb();
});

describe("the customer's start code (06 §5)", () => {
  it("hidden while pending; shown from assigned until arrived; gone once the job starts or the code is used", async () => {
    expect((await getBookingForCustomer(c, await bookingAt("pending"))).startOtp).toBeNull();
    for (const status of BEFORE_START) {
      expect((await getBookingForCustomer(c, await bookingAt(status))).startOtp).toBe(OTP);
    }
    for (const status of ["inspecting", "estimate_sent", "in_repair", "completed", "cancelled"] as const) {
      expect((await getBookingForCustomer(c, await bookingAt(status))).startOtp).toBeNull();
    }
    const used = await bookingAt("arrived");
    await db.update(bookingOtps).set({ verifiedAt: new Date() }).where(eq(bookingOtps.bookingId, used));
    expect((await getBookingForCustomer(c, used)).startOtp).toBeNull();
  });

  it("another customer can't open the booking, so not its code either", async () => {
    const id = await bookingAt("assigned");
    // The owner's view has it, under exactly one key — which also shows otpLeaks() finds it.
    expect(otpLeaks(await getBookingForCustomer(c, id))).toEqual(["$.startOtp"]);
    await rejects(getBookingForCustomer(otherCustomer, id), "NOT_FOUND");
    await rejects(getBookingStatus(otherCustomer, id), "NOT_FOUND");
  });
});

describe("no mechanic-facing read returns it", () => {
  it("job detail, job lists, home, status poll and estimate builder — before the job starts", async () => {
    for (const status of BEFORE_START) {
      const id = await bookingAt(status);
      const reads = {
        detail: await getBookingForMechanic(m, id),
        assigned: await listAssignedBookings(m),
        today: await listPartnerJobs(m, "today"),
        upcoming: await listPartnerJobs(m, "upcoming"),
        completed: await listPartnerJobs(m, "completed"),
        home: await getPartnerHome(m),
        status: await getBookingStatus(m, id),
        builder: await getEstimateBuilder(m, id),
      };
      // Not vacuous: the reads really are about this booking.
      expect(reads.detail).toMatchObject({ id, status, startCodeTriesLeft: 5 });
      expect(reads.today.items.map((j) => j.id)).toContain(id);
      expect(reads.assigned.map((j) => j.id)).toContain(id);
      expect(otpLeaks(reads)).toEqual([]);
    }
  });

  it("verifyStartOtp never echoes the code, right or wrong", async () => {
    const id = await bookingAt("arrived");
    const wrong = await verifyStartOtp(m, id, "9999").catch((e: unknown) => e);
    expect(wrong).toBeInstanceOf(AppError);
    expect((wrong as AppError).code).toBe("OTP_INVALID");
    expect((wrong as AppError).message).not.toContain(OTP);
    const right = await verifyStartOtp(m, id, OTP);
    expect(right).toEqual({ id, status: "inspecting" });
    expect(otpLeaks(await getBookingForMechanic(m, id))).toEqual([]);
  });

  it("staff reads don't carry it either", async () => {
    const id = await bookingAt("assigned");
    expect(otpLeaks(await getBookingForAdmin(admin, id))).toEqual([]);
    expect(otpLeaks(await listBookingsForAdmin(admin, { mechanicId: m.userId, pageSize: 200 }))).toEqual([]);
  });
});

describe("the technician's number for the customer (NFR-S-05)", () => {
  it("from assigned through in_repair and until 24 h after completion; never while pending or cancelled", async () => {
    expect((await getBookingForCustomer(c, await bookingAt("pending"))).mechanicPhone).toBeNull();
    for (const status of ON_JOB) {
      expect((await getBookingForCustomer(c, await bookingAt(status))).mechanicPhone).toBe(m.phone);
    }
    const doneAt = new Date("2026-12-10T10:00:00Z");
    const done = await bookingAt("completed", { completedAt: doneAt });
    const at = (h: number) => ({ now: new Date(doneAt.getTime() + h * 3600_000) });
    expect((await getBookingForCustomer(c, done, at(23.9))).mechanicPhone).toBe(m.phone);
    const later = await getBookingForCustomer(c, done, at(24));
    expect(later.mechanicPhone).toBeNull();
    expect(later.mechanic?.id).toBe(m.userId); // the card stays, without the number
    expect((await getBookingForCustomer(c, await bookingAt("cancelled"))).mechanicPhone).toBeNull();
  });

  it("the public card itself never carries the number", async () => {
    const view = await getBookingForCustomer(c, await bookingAt("assigned"));
    expect(view.mechanic).not.toHaveProperty("phone");
    expect(await getMechanicPublic(m.userId)).not.toHaveProperty("phone");
  });
});

describe("old job addresses for the technician (Q19, ADR-036)", () => {
  it("street line, landmark and pin while the job is on and 7 days after it ended; then area, city and PIN only", async () => {
    const doneAt = new Date("2026-12-10T10:00:00Z");
    const done = await bookingAt("completed", { completedAt: doneAt });
    await db.update(bookings).set({ lat: 25.4182, lng: 86.1272, addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: "Near the school", city: "Begusarai", pincode: "851134" } }).where(eq(bookings.id, done));
    const at = (days: number) => ({ now: new Date(doneAt.getTime() + days * 24 * 3600_000) });

    const week = await getBookingForMechanic(m, done, at(6.9));
    expect(week.addressSnapshot).toMatchObject({ line1: "Ward 7", landmark: "Near the school" });
    expect([week.lat, week.lng, week.streetHidden]).toEqual([25.4182, 86.1272, false]);

    const later = await getBookingForMechanic(m, done, at(7));
    expect(later.addressSnapshot).toEqual({ label: "Home", line1: "", area: "Ulao", landmark: null, city: "Begusarai", pincode: "851134" });
    expect([later.lat, later.lng, later.streetHidden]).toEqual([null, null, true]);

    const cancelled = await bookingAt("cancelled");
    await db.update(bookings).set({ cancelledAt: new Date(doneAt.getTime() - 8 * 24 * 3600_000) }).where(eq(bookings.id, cancelled));
    expect((await getBookingForMechanic(m, cancelled, at(0))).streetHidden).toBe(true);
    expect((await getBookingForMechanic(m, await bookingAt("assigned"), at(30))).streetHidden).toBe(false);
  });

  it("job lists and the home card never carry the street line (they show area and city)", async () => {
    await bookingAt("assigned");
    const { items } = await listPartnerJobs(m, "today");
    expect(items.length).toBeGreaterThan(0);
    for (const job of items) expect(job.addressSnapshot).toMatchObject({ line1: "", landmark: null, area: "Ulao", city: "Begusarai" });
    const { nextJob } = await getPartnerHome(m);
    expect(nextJob?.addressSnapshot.line1).toBe("");
  });
});
