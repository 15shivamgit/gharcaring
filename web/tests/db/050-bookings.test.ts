import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { bookingEvents, bookingOtps, bookings, mechanics, type AddressSnapshot } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { nextBookingCode } from "@/lib/services/booking-code";
import { BOOKING_CODE } from "@/lib/bookings/code";
import {
  getBookingForAdmin,
  getBookingForCustomer,
  getBookingForMechanic,
  listAssignedBookings,
  listBookingsForAdmin,
  listOwnBookings,
} from "@/lib/data/bookings";
import { getMechanicPublic, getOwnMechanic, listMechanicsForAdmin } from "@/lib/data/mechanics";
import { setRole } from "@/lib/services/profiles";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getAuth } from "@/lib/auth/config";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { DEMO_USERS, seedDemoUsers } from "@/db/seed/demo";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P2-T02: mechanics core, booking tables, booking codes, booking read rules (03-data-model §3a).

const db = requireDb();
const created: string[] = [];
let alice: Actor & { phone: string }; // customer with the booking
let bob: Actor; // another customer
let fixer: Actor; // assigned mechanic
let other: Actor; // unassigned mechanic
let admin: Actor;
let categoryId: string;
let bookingId: string;
const OTP = "4821";
/** The OTP as a JSON value: the bare digits can turn up inside a random uuid (hex), which is not a leak. */
const OTP_VALUE = `"${OTP}"`;

async function expectCode(promise: Promise<unknown>, code: AppError["code"]) {
  await expect(promise).rejects.toSatisfy((e: unknown) => e instanceof AppError && e.code === code);
}

const address: AddressSnapshot = {
  label: "Home",
  line1: "House 12, Ward 5",
  area: "Vishnupur",
  landmark: null,
  city: "Begusarai",
  pincode: "851101",
};

/** Test-only booking insert (the real createBooking service is P2-T03). */
async function insertBooking(customer: Actor, mechanicId: string | null, status: BookingStatus): Promise<string> {
  const id = uuidv7();
  await withTxRetry(() =>
    db.transaction(async (tx) => {
      const code = await nextBookingCode(tx);
      await tx.insert(bookings).values({
        id,
        code,
        customerId: customer.userId,
        mechanicId,
        categoryId,
        status,
        addressSnapshot: address,
        scheduledDate: "2026-12-10",
        timeSlot: "12_15",
        issueTags: ["Not cooling"],
        inspectionFeePaise: 19900,
        totalDuePaise: 19900,
        createdBy: customer.userId,
        flags: ["location_mismatch"],
      });
      await tx.insert(bookingOtps).values({ bookingId: id, otp: OTP });
      await tx.insert(bookingEvents).values([
        { bookingId: id, actorType: "customer", actorId: customer.userId, toStatus: "pending", event: "created" },
        { bookingId: id, actorType: "admin", event: "note", payload: { text: "VIP, call before" } },
        { bookingId: id, actorType: "admin", fromStatus: "pending", toStatus: "assigned", event: "assigned" },
      ]);
    }),
  );
  return id;
}

beforeAll(async () => {
  await seedCatalog(db);
  categoryId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  alice = await createTestUser("customer");
  bob = await createTestUser("customer");
  admin = await createTestUser("admin");
  fixer = await createTestMechanic("approved", [categoryId]);
  other = await createTestMechanic("approved");
  created.push(alice.userId, bob.userId, admin.userId, fixer.userId, other.userId);
  bookingId = await insertBooking(alice, fixer.userId, "assigned");
});

afterAll(async () => {
  await deleteTestUsers(created);
  await closeDb();
});

describe("booking codes", () => {
  it("parallel bookings get unique, consecutive GCYYMM-##### codes", async () => {
    const codes = await Promise.all(
      Array.from({ length: 12 }, () => withTxRetry(() => db.transaction((tx) => nextBookingCode(tx)))),
    );
    expect(new Set(codes).size).toBe(12);
    for (const c of codes) expect(c).toMatch(BOOKING_CODE);
    const seqs = codes.map((c) => Number(c.slice(-5))).sort((a, b) => a - b);
    expect(seqs.at(-1)! - seqs[0]!).toBe(11);
  });

  it("the city column is generated from the address snapshot", async () => {
    const [row] = await db.select({ city: bookings.city }).from(bookings).where(eq(bookings.id, bookingId));
    expect(row?.city).toBe("Begusarai");
  });
});

describe("customer", () => {
  it("sees own booking with OTP, public mechanic info and non-internal events", async () => {
    const b = await getBookingForCustomer(alice, bookingId);
    expect(b.code).toMatch(BOOKING_CODE);
    expect(b.category.slug).toBe("ac-repair");
    expect(b.startOtp).toBe(OTP);
    expect(b.events.map((e) => e.event)).toEqual(["created", "assigned"]);
    expect(Object.keys(b.mechanic!).sort()).toEqual(
      ["avatarFileId", "fullName", "id", "jobsCompleted", "ratingAvg", "ratingCount", "skills"].sort(),
    );
    expect(b).not.toHaveProperty("flags");
    expect((await listOwnBookings(alice)).items.map((x) => x.id)).toContain(bookingId);
  });

  it("another customer can't see it", async () => {
    await expectCode(getBookingForCustomer(bob, bookingId), "NOT_FOUND");
    expect((await listOwnBookings(bob)).items.map((x) => x.id)).not.toContain(bookingId);
  });

  it("the OTP disappears once used", async () => {
    await db.update(bookingOtps).set({ verifiedAt: new Date() }).where(eq(bookingOtps.bookingId, bookingId));
    expect((await getBookingForCustomer(alice, bookingId)).startOtp).toBeNull();
    await db.update(bookingOtps).set({ verifiedAt: null }).where(eq(bookingOtps.bookingId, bookingId));
  });
});

describe("mechanic", () => {
  it("the assigned mechanic sees the job and the customer's name — never the OTP", async () => {
    const b = await getBookingForMechanic(fixer, bookingId);
    expect(b.customer.fullName).toBeNull(); // test users have no name; the field is there
    expect(b.addressSnapshot.line1).toBe("House 12, Ward 5");
    expect(b.events.map((e) => e.event)).toEqual(["created", "assigned"]);
    const json = JSON.stringify(b);
    expect(json).not.toContain(OTP_VALUE);
    expect(json).not.toMatch(/"(otp|startOtp)"/);
    expect((await listAssignedBookings(fixer)).map((x) => x.id)).toContain(bookingId);
  });

  it("shows the customer's number only from assigned until 24 h after completion (NFR-S-05)", async () => {
    const id = await insertBooking(alice, fixer.userId, "assigned");
    expect((await getBookingForMechanic(fixer, id)).customer.phone).toBe(alice.phone);
    expect((await getBookingForMechanic(fixer, id)).startCodeTriesLeft).toBe(5);
    await db.update(bookingOtps).set({ attempts: 3 }).where(eq(bookingOtps.bookingId, id));
    expect((await getBookingForMechanic(fixer, id)).startCodeTriesLeft).toBe(2);

    const doneAt = new Date("2026-12-10T10:00:00Z");
    await db.update(bookings).set({ status: "completed", completedAt: doneAt }).where(eq(bookings.id, id));
    const at = (h: number) => ({ now: new Date(doneAt.getTime() + h * 3600_000) });
    expect((await getBookingForMechanic(fixer, id, at(23.9))).customer.phone).toBe(alice.phone);
    expect((await getBookingForMechanic(fixer, id, at(24))).customer.phone).toBeNull();

    await db.update(bookings).set({ status: "cancelled", completedAt: null }).where(eq(bookings.id, id));
    expect((await getBookingForMechanic(fixer, id)).customer.phone).toBeNull();
  });

  it("other mechanics and customers can't use the mechanic view", async () => {
    await expectCode(getBookingForMechanic(other, bookingId), "NOT_FOUND");
    await expectCode(getBookingForMechanic(alice, bookingId), "NOT_FOUND");
    expect((await listAssignedBookings(other)).map((x) => x.id)).not.toContain(bookingId);
  });
});

describe("staff", () => {
  it("admin lists/filters all bookings and sees internal events, but not the OTP", async () => {
    const list = await listBookingsForAdmin(admin, { status: "assigned", city: "Begusarai", pageSize: 200 });
    expect(list.items.map((x) => x.id)).toContain(bookingId);
    expect(await listBookingsForAdmin(admin, { status: "completed", city: "Nowhere" })).toMatchObject({ items: [], total: 0 });

    const b = await getBookingForAdmin(admin, bookingId);
    expect(b.events.map((e) => e.event)).toContain("note");
    expect(b.flags).toEqual(["location_mismatch"]);
    const json = JSON.stringify(b);
    expect(json).not.toContain(OTP_VALUE);
    expect(json).not.toMatch(/"(otp|startOtp)"/);
  });

  it("non-staff can't use admin reads", async () => {
    await expectCode(listBookingsForAdmin(alice), "FORBIDDEN");
    await expectCode(getBookingForAdmin(fixer, bookingId), "FORBIDDEN");
  });
});

describe("mechanics", () => {
  it("choosing the mechanic role creates a draft mechanics row", async () => {
    const u = await createTestUser(null);
    created.push(u.userId);
    await setRole(u, "mechanic");
    const own = await getOwnMechanic({ userId: u.userId, role: "mechanic" });
    expect(own.status).toBe("draft");
    expect(own.languages).toEqual([]);
  });

  it("the public subset has only public fields", async () => {
    const pub = await getMechanicPublic(fixer.userId);
    expect(pub?.skills.map((s) => s.slug)).toEqual(["ac-repair"]);
    expect(pub).not.toHaveProperty("phone");
    expect(pub).not.toHaveProperty("upiId");
  });

  it("only staff list mechanics", async () => {
    expect((await listMechanicsForAdmin(admin, { status: "approved" })).some((m) => m.id === fixer.userId)).toBe(true);
    await expectCode(listMechanicsForAdmin(fixer), "FORBIDDEN");
  });
});

describe("demo seed", () => {
  it("is idempotent and gives two approved mechanics with skills", async () => {
    await seedDemoUsers(db);
    expect(await seedDemoUsers(db)).toBe(0);
    const approved = await listMechanicsForAdmin(admin, { status: "approved" });
    const demoPhones = DEMO_USERS.filter((u) => u.mechanic?.status === "approved").map((u) => u.phone);
    const demo = approved.filter((m) => demoPhones.includes(m.phone));
    expect(demo).toHaveLength(2);
    for (const m of demo) expect(m.skills.length).toBeGreaterThan(0);
    const [row] = await db.select().from(mechanics).where(eq(mechanics.id, demo[0]!.id));
    expect(row?.reviewedAt).toBeInstanceOf(Date);
  });

  it("a demo user can log in with the test OTP", async () => {
    const phone = "+919999900002";
    const auth = getAuth();
    await auth.api.sendPhoneNumberOTP({ body: { phoneNumber: phone } });
    const result = await auth.api.verifyPhoneNumber({ body: { phoneNumber: phone, code: "123456" } });
    expect(result?.status).toBe(true);
    expect(result?.user.phoneNumber).toBe(phone);
  });
});
