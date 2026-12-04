import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { adminAuditLog, bookingEvents, bookings, profiles, user } from "@/lib/db/schema";
import { createAddress } from "@/lib/data/addresses";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { listBookingsForAdmin } from "@/lib/data/bookings";
import { findCallerByPhone } from "@/lib/data/admin-customers";
import { createBooking } from "@/lib/services/bookings";
import { adminCreateBooking, MAX_ASSISTED_PER_ADMIN_PER_DAY } from "@/lib/services/assisted-booking";
import { adminCreateBookingInput, type AdminCreateBookingInput } from "@/lib/validation/booking";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers, randomPhone } from "./helpers";

// P2-T14: staff book for a caller — new or existing customer, verbal consent, source, caps, audit.

const db = requireDb();
const created: string[] = [];
let admin: Actor;
let acId: string;

const home = { label: "Home", line1: "Ward 9, Station Road", area: "Ulao", city: "Begusarai", pincode: "851134" };

let dayOffset = 0;
/** Each call gets its own future day (and clock). */
function nextDay() {
  const day = new Date(Date.UTC(2033, 2, 1 + dayOffset++, 3, 0));
  return { now: day, date: day.toISOString().slice(0, 10) };
}

function input(phone: string, date: string, extra: Partial<AdminCreateBookingInput> = {}): AdminCreateBookingInput {
  return {
    phone,
    fullName: "Ramesh Kumar",
    verbalConsent: true,
    newAddress: home,
    source: "phone",
    categoryId: acId,
    scheduledDate: date,
    timeSlot: "15_18",
    issueTags: ["Not cooling"],
    ...extra,
  } as AdminCreateBookingInput;
}

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

const userByPhone = async (phone: string) => (await db.select().from(user).where(eq(user.phoneNumber, phone)))[0];
const profileOf = async (id: string) => (await db.select().from(profiles).where(eq(profiles.id, id)))[0]!;
const bookingRow = async (id: string) => (await db.select().from(bookings).where(eq(bookings.id, id)))[0]!;

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  admin = await createTestUser("admin");
  created.push(admin.userId);
});

afterAll(async () => {
  await deleteTestUsers(created); // bookings (incl. those created by the admin) go first
  await closeDb();
});

describe("validation", () => {
  it("normalises Indian mobiles and needs exactly one address choice", () => {
    const base = input("098765 43210", "2033-01-01");
    expect(adminCreateBookingInput.parse(base).phone).toBe("+919876543210");
    expect(adminCreateBookingInput.parse({ ...base, phone: "+91 98765-43210" }).phone).toBe("+919876543210");
    expect(adminCreateBookingInput.safeParse({ ...base, phone: "12345" }).success).toBe(false);
    expect(adminCreateBookingInput.safeParse({ ...base, phone: "5876543210" }).success).toBe(false);
    expect(adminCreateBookingInput.safeParse({ ...base, newAddress: undefined }).success).toBe(false);
    expect(adminCreateBookingInput.safeParse({ ...base, addressId: "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b" }).success).toBe(false);
    expect(adminCreateBookingInput.safeParse({ ...base, source: "app" }).success).toBe(false);
  });
});

describe("adminCreateBooking", () => {
  it("a new number creates the user + customer profile with verbal consent, a default address and the booking", async () => {
    const phone = randomPhone();
    const { now, date } = nextDay();
    const b = await adminCreateBooking(admin, input(phone, date, { source: "whatsapp" }), { now });
    const u = await userByPhone(phone);
    expect(u).toBeDefined();
    created.push(u!.id);
    expect(b).toMatchObject({ duplicate: false, customerId: u!.id, newCustomer: true });
    expect(u!.phoneNumberVerified).toBe(true);
    expect(u!.name).toBe("Ramesh Kumar");

    const p = await profileOf(u!.id);
    expect(p).toMatchObject({ role: "customer", fullName: "Ramesh Kumar", phone, verbalConsentBy: admin.userId, consentAt: null });
    expect(p.verbalConsentAt?.getTime()).toBe(now.getTime());

    const row = await bookingRow(b.id);
    expect(row).toMatchObject({ customerId: u!.id, createdBy: admin.userId, source: "whatsapp", status: "pending" });
    expect(row.addressSnapshot).toMatchObject({ line1: home.line1, city: "Begusarai" });

    const [event] = await db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, b.id));
    expect(event).toMatchObject({ actorType: "admin", actorId: admin.userId, event: "created" });
    expect(event!.payload).toEqual({ code: b.code, source: "whatsapp" });

    const [audit] = await db.select().from(adminAuditLog).where(eq(adminAuditLog.targetId, b.id));
    expect(audit).toMatchObject({ action: "booking.create", adminId: admin.userId, targetTable: "bookings" });
    expect(audit!.payload).toEqual({ source: "whatsapp", customerId: u!.id, newCustomer: true, newAddress: true });

    // The caller lookup now finds them, with the saved address and the booking.
    const caller = await findCallerByPhone(admin, phone);
    expect(caller).toMatchObject({ found: true, id: u!.id, fullName: "Ramesh Kumar", role: "customer", bookable: true, hasConsent: true, bookingCount: 1 });
    if (!caller.found) throw new Error("unreachable");
    expect(caller.addresses).toHaveLength(1);
    expect(caller.addresses[0]!.isDefault).toBe(true);
    expect(caller.recent[0]).toMatchObject({ id: b.id, code: b.code, status: "pending" });

    // Second call: the saved address is reused, name/consent not needed again.
    const next = nextDay();
    const again = await adminCreateBooking(
      admin,
      input(phone, next.date, { fullName: null, verbalConsent: false, newAddress: undefined, addressId: caller.addresses[0]!.id }),
      next,
    );
    expect(again).toMatchObject({ customerId: u!.id, newCustomer: false, duplicate: false });
  });

  it("a new number needs a name and verbal consent; nothing is created without them", async () => {
    const phone = randomPhone();
    const { now, date } = nextDay();
    await rejects(adminCreateBooking(admin, input(phone, date, { fullName: null }), { now }), "NAME_REQUIRED");
    await rejects(adminCreateBooking(admin, input(phone, date, { verbalConsent: false }), { now }), "CONSENT_REQUIRED");
    expect(await userByPhone(phone)).toBeUndefined();
    expect(await findCallerByPhone(admin, phone)).toEqual({ found: false, phone });
  });

  it("an app customer is reused: their name and consent stay; the 5-a-day app limit does not apply", async () => {
    const c = await createTestUser("customer");
    created.push(c.userId);
    await db.update(profiles).set({ fullName: "Sita Devi", consentAt: new Date("2033-01-01T00:00:00Z") }).where(eq(profiles.id, c.userId));
    const address = await createAddress(c, home);
    const { now, date } = nextDay();
    // Five app bookings today already (the customer's own daily limit).
    for (const slot of ["09_12", "12_15", "15_18", "09_12", "12_15"] as const) {
      await createBooking(c, { categoryId: acId, addressId: address.id, scheduledDate: date, timeSlot: slot, issueTags: [] }, { now });
    }
    await rejects(
      createBooking(c, { categoryId: acId, addressId: address.id, scheduledDate: date, timeSlot: "12_15", issueTags: [] }, { now }),
      "DAILY_LIMIT_REACHED",
    );

    const b = await adminCreateBooking(
      admin,
      input(c.phone, date, { fullName: "Someone Else", verbalConsent: false, newAddress: undefined, addressId: address.id, source: "walk_in" }),
      { now },
    );
    expect(b).toMatchObject({ customerId: c.userId, newCustomer: false });
    const p = await profileOf(c.userId);
    expect(p.fullName).toBe("Sita Devi");
    expect(p.verbalConsentAt).toBeNull(); // app consent already on file
    expect((await bookingRow(b.id)).source).toBe("walk_in");
  });

  it("someone else's address is NOT_FOUND", async () => {
    const other = await createTestUser("customer");
    const c = await createTestUser("customer");
    created.push(other.userId, c.userId);
    await db.update(profiles).set({ fullName: "Other", consentAt: new Date() }).where(eq(profiles.id, c.userId));
    const theirs = await createAddress(other, home);
    const { now, date } = nextDay();
    await rejects(adminCreateBooking(admin, input(c.phone, date, { newAddress: undefined, addressId: theirs.id }), { now }), "NOT_FOUND");
  });

  it("a half-made account (no name, no consent, no role) is completed by staff", async () => {
    const c = await createTestUser(null);
    created.push(c.userId);
    const { now, date } = nextDay();
    await rejects(adminCreateBooking(admin, input(c.phone, date, { fullName: null }), { now }), "NAME_REQUIRED");
    const b = await adminCreateBooking(admin, input(c.phone, date, { fullName: "Mohan Lal" }), { now });
    expect(b.newCustomer).toBe(false);
    expect(await profileOf(c.userId)).toMatchObject({ role: "customer", fullName: "Mohan Lal", verbalConsentBy: admin.userId });
  });

  it("technician and staff numbers are NOT_A_CUSTOMER", async () => {
    const mech = await createTestMechanic("approved", [acId]);
    const otherAdmin = await createTestUser("admin");
    created.push(mech.userId, otherAdmin.userId);
    const { now, date } = nextDay();
    await rejects(adminCreateBooking(admin, input(mech.phone, date), { now }), "NOT_A_CUSTOMER");
    await rejects(adminCreateBooking(admin, input(otherAdmin.phone, date), { now }), "NOT_A_CUSTOMER");
    expect(await findCallerByPhone(admin, mech.phone)).toMatchObject({ found: true, role: "mechanic", bookable: false });
  });

  it("the same clientRequestId returns the first booking", async () => {
    const phone = randomPhone();
    const { now, date } = nextDay();
    const clientRequestId = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
    const first = await adminCreateBooking(admin, input(phone, date, { clientRequestId }), { now });
    created.push(first.customerId);
    const second = await adminCreateBooking(admin, input(phone, date, { clientRequestId }), { now });
    expect(second).toMatchObject({ id: first.id, code: first.code, duplicate: true });
    expect(await db.select().from(bookings).where(eq(bookings.customerId, first.customerId))).toHaveLength(1);
  });

  it("only staff can book for others or look callers up", async () => {
    const c = await createTestUser("customer");
    created.push(c.userId);
    const { now, date } = nextDay();
    await rejects(adminCreateBooking(c, input(randomPhone(), date), { now }), "FORBIDDEN");
    await rejects(findCallerByPhone(c, randomPhone()), "FORBIDDEN");
  });

  it(`each admin may make ${MAX_ASSISTED_PER_ADMIN_PER_DAY} assisted bookings a day`, async () => {
    const busy = await createTestUser("admin");
    created.push(busy.userId);
    const phone = randomPhone();
    const { now, date } = nextDay();
    const first = await adminCreateBooking(busy, input(phone, date), { now });
    created.push(first.customerId);
    const caller = await findCallerByPhone(busy, phone);
    if (!caller.found) throw new Error("unreachable");
    const reuse = { fullName: null, verbalConsent: false, newAddress: undefined, addressId: caller.addresses[0]!.id };
    for (let i = 1; i < MAX_ASSISTED_PER_ADMIN_PER_DAY; i++) await adminCreateBooking(busy, input(phone, date, reuse), { now });
    await rejects(adminCreateBooking(busy, input(phone, date, reuse), { now }), "ASSISTED_LIMIT_REACHED");
    // Another admin is not affected.
    await adminCreateBooking(admin, input(phone, date, reuse), { now });
  }, 60_000);
});

describe("staff list", () => {
  it("filters by source", async () => {
    const whatsapp = await listBookingsForAdmin(admin, { source: "whatsapp", pageSize: 200 });
    expect(whatsapp.items.length).toBeGreaterThan(0);
    expect(whatsapp.items.every((r) => r.source === "whatsapp")).toBe(true);
    const walkIn = await listBookingsForAdmin(admin, { source: "walk_in", pageSize: 200 });
    expect(walkIn.items.every((r) => r.source === "walk_in")).toBe(true);
  });
});
