import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { appSettings, bookingEvents, bookingOtps, bookings, serviceCategories } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { uuidv7 } from "@/lib/db/ids";
import { BOOKING_CODE } from "@/lib/bookings/code";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { createAddress, deleteAddress, updateAddress } from "@/lib/data/addresses";
import { getActiveBookingForCustomer, getBookingForCustomer } from "@/lib/data/bookings";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { setSetting } from "@/lib/data/settings";
import {
  MAX_BOOKINGS_PER_DAY,
  cancelBooking,
  createBooking,
  rescheduleBooking,
} from "@/lib/services/bookings";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P2-T03: booking services — createBooking, cancelBooking, rescheduleBooking (06-module-booking §2/§3/§7/§9).

const db = requireDb();
const created: string[] = [];
let categoryId: string;
let categoryFee: number;
let admin: Actor;
let mechanic: Actor;

const tomorrow = () => addDays(todayIST(), 1);

type Customer = Actor & { addressId: string };

async function newCustomer(city = "Begusarai", { pin = true } = {}): Promise<Customer> {
  const user = await createTestUser("customer");
  created.push(user.userId);
  const address = await createAddress(user, {
    label: "Home",
    line1: "Ward 7, Near Primary School",
    area: "Ulao",
    landmark: "Near Shiv Mandir",
    city,
    pincode: "851134",
    ...(pin ? { lat: 25.4182, lng: 86.1272 } : {}),
  });
  return { ...user, addressId: address.id };
}

function book(c: Customer, extra: Record<string, unknown> = {}, now?: Date) {
  return createBooking(
    c,
    { categoryId, addressId: c.addressId, scheduledDate: tomorrow(), timeSlot: "09_12", issueTags: ["Not cooling"], ...extra },
    now ? { now } : {},
  );
}

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  const error = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error, `expected ${code}`).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}

async function row(id: string) {
  const [b] = await db.select().from(bookings).where(eq(bookings.id, id));
  return b!;
}

async function events(id: string) {
  return db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, id)).orderBy(bookingEvents.id);
}

/** Moves a booking along without the Phase 3 services (startJourney etc. don't exist yet). */
async function forceStatus(id: string, status: BookingStatus) {
  await db.update(bookings).set({ status, mechanicId: status === "pending" ? null : mechanic.userId }).where(eq(bookings.id, id));
}

beforeAll(async () => {
  await seedCatalog(db);
  const category = (await getActiveCategoryBySlug("ac-repair"))!;
  categoryId = category.id;
  categoryFee = category.inspectionFeePaise;
  admin = await createTestUser("admin");
  mechanic = await createTestMechanic("approved", [categoryId]);
  created.push(admin.userId, mechanic.userId);
});

afterAll(async () => {
  await db.delete(appSettings).where(eq(appSettings.key, "slots_enabled"));
  await db.delete(appSettings).where(eq(appSettings.key, "late_cancel_fee_paise"));
  await deleteTestUsers(created);
  await closeDb();
});

describe("createBooking", () => {
  it("creates a pending booking with fee + address snapshot, OTP and a `created` event", async () => {
    const c = await newCustomer();
    const result = await book(c, { issueNote: "  Gas leak maybe  ", issueTags: ["Not cooling", "Noise", "Noise"] });
    expect(result.code).toMatch(BOOKING_CODE);
    expect(result.duplicate).toBe(false);

    const b = await row(result.id);
    expect(b).toMatchObject({
      customerId: c.userId,
      createdBy: c.userId,
      categoryId,
      status: "pending",
      source: "app",
      city: "Begusarai",
      scheduledDate: tomorrow(),
      timeSlot: "09_12",
      issueTags: ["Not cooling", "Noise"],
      issueNote: "Gas leak maybe",
      inspectionFeePaise: categoryFee,
      totalDuePaise: categoryFee,
      cancellationFeePaise: 0,
      mechanicId: null,
      lat: 25.4182,
      lng: 86.1272,
    });
    expect(b.addressSnapshot).toEqual({
      label: "Home",
      line1: "Ward 7, Near Primary School",
      area: "Ulao",
      landmark: "Near Shiv Mandir",
      city: "Begusarai",
      pincode: "851134",
    });

    const [otp] = await db.select().from(bookingOtps).where(eq(bookingOtps.bookingId, result.id));
    expect(otp!.otp).toMatch(/^\d{4}$/);
    expect((await getBookingForCustomer(c, result.id)).startOtp).toBeNull(); // the customer sees it once assigned (06 §5)

    const [event] = await events(result.id);
    expect(event).toMatchObject({ event: "created", actorType: "customer", actorId: c.userId, fromStatus: null, toStatus: "pending" });
  });

  it("snapshots stay frozen when the address or the fee changes later", async () => {
    const c = await newCustomer();
    const { id } = await book(c);
    await updateAddress(c, c.addressId, {
      label: "Office",
      line1: "Main Road, Shop 4",
      area: "Station Road",
      landmark: null,
      city: "Begusarai",
      pincode: "851101",
    });
    await db.update(serviceCategories).set({ inspectionFeePaise: categoryFee + 5000 }).where(eq(serviceCategories.id, categoryId));
    try {
      const b = await row(id);
      expect(b.addressSnapshot.line1).toBe("Ward 7, Near Primary School");
      expect(b.inspectionFeePaise).toBe(categoryFee);
      const next = await row((await book(c, { timeSlot: "12_15" })).id);
      expect(next.inspectionFeePaise).toBe(categoryFee + 5000);
      expect(next.addressSnapshot.label).toBe("Office");
    } finally {
      await db.update(serviceCategories).set({ inspectionFeePaise: categoryFee }).where(eq(serviceCategories.id, categoryId));
    }
  });

  it("only customers may book", async () => {
    const c = await newCustomer();
    const input = { categoryId, addressId: c.addressId, scheduledDate: tomorrow(), timeSlot: "09_12" as const };
    await rejects(createBooking(admin, input), "FORBIDDEN");
    await rejects(createBooking(mechanic, input), "FORBIDDEN");
  });

  it("the address must be the caller's own, live address", async () => {
    const c = await newCustomer();
    const other = await newCustomer();
    await rejects(book(c, { addressId: other.addressId }), "NOT_FOUND");
    await rejects(book(c, { addressId: uuidv7() }), "NOT_FOUND");
    await deleteAddress(c, c.addressId);
    await rejects(book(c), "NOT_FOUND");
  });

  it("the category must exist and be active", async () => {
    const c = await newCustomer();
    await rejects(book(c, { categoryId: uuidv7() }), "NOT_FOUND");
    const induction = await getActiveCategoryBySlug("induction-repair");
    expect(induction).toBeTruthy();
    await db.update(serviceCategories).set({ isActive: false }).where(eq(serviceCategories.id, induction!.id));
    try {
      await rejects(book(c, { categoryId: induction!.id }), "NOT_FOUND");
    } finally {
      await db.update(serviceCategories).set({ isActive: true }).where(eq(serviceCategories.id, induction!.id));
    }
  });

  it("an address without a pin: its city must have an active service area (P4-T05; pins: 590)", async () => {
    const patna = await newCustomer("Patna", { pin: false }); // seeded, inactive
    await rejects(book(patna), "AREA_NOT_SERVICEABLE");
    const nowhere = await newCustomer("Gaya", { pin: false }); // not an area at all
    await rejects(book(nowhere), "AREA_NOT_SERVICEABLE");
  });

  it("date: today .. today + 14 (IST); real calendar dates only", async () => {
    const c = await newCustomer();
    const today = todayIST();
    await rejects(book(c, { scheduledDate: addDays(today, -1) }), "SLOT_UNAVAILABLE");
    await rejects(book(c, { scheduledDate: addDays(today, 15) }), "SLOT_UNAVAILABLE");
    await rejects(book(c, { scheduledDate: "2027-02-30" }), "SLOT_UNAVAILABLE");
    await rejects(book(c, { scheduledDate: "next week" }), "VALIDATION");
    expect((await book(c, { scheduledDate: addDays(today, 14) })).code).toMatch(BOOKING_CODE);
  });

  it("same-day slot only if it ends ≥ 2 h from now", async () => {
    const c = await newCustomer();
    const day = addDays(todayIST(), 2);
    const at = (hhmm: string) => new Date(`${day}T${hhmm}:00+05:30`);
    // 13:10 IST: 12–15 ends in 1 h 50 m → no; 15–18 → yes.
    await rejects(book(c, { scheduledDate: day, timeSlot: "12_15" }, at("13:10")), "SLOT_UNAVAILABLE");
    await rejects(book(c, { scheduledDate: day, timeSlot: "09_12" }, at("13:10")), "SLOT_UNAVAILABLE");
    expect((await book(c, { scheduledDate: day, timeSlot: "15_18" }, at("13:10"))).duplicate).toBe(false);
    // 12:59 IST: 12–15 still ends 2 h 1 m away → yes.
    expect((await book(c, { scheduledDate: day, timeSlot: "12_15" }, at("12:59"))).duplicate).toBe(false);
  });

  it("slot must be enabled in app_settings.slots_enabled", async () => {
    const c = await newCustomer();
    await rejects(book(c, { timeSlot: "18_20" }), "SLOT_UNAVAILABLE");
    await setSetting(admin, "slots_enabled", ["09_12", "12_15", "15_18", "18_20"]);
    expect((await book(c, { timeSlot: "18_20" })).code).toMatch(BOOKING_CODE);
    await setSetting(admin, "slots_enabled", ["15_18"]);
    await rejects(book(c, { timeSlot: "09_12" }), "SLOT_UNAVAILABLE");
    await db.delete(appSettings).where(eq(appSettings.key, "slots_enabled"));
  });

  it(`at most ${MAX_BOOKINGS_PER_DAY} self-made bookings per customer per IST day`, async () => {
    const c = await newCustomer();
    const ids: string[] = [];
    for (let i = 0; i < MAX_BOOKINGS_PER_DAY; i++) ids.push((await book(c)).id);
    await rejects(book(c), "DAILY_LIMIT_REACHED");

    // Cancelled ones still count (it's an abuse guard).
    await cancelBooking(c, ids[0]!, "test");
    await rejects(book(c), "DAILY_LIMIT_REACHED");

    // Assisted bookings (created by staff, 06 §11) don't count.
    await db.update(bookings).set({ createdBy: admin.userId }).where(eq(bookings.id, ids[1]!));
    expect((await book(c)).duplicate).toBe(false);
    await rejects(book(c), "DAILY_LIMIT_REACHED");

    // A new India day starts a fresh count.
    const tomorrowMorning = new Date(`${tomorrow()}T06:00:00+05:30`);
    expect((await book(c, { scheduledDate: tomorrow(), timeSlot: "15_18" }, tomorrowMorning)).duplicate).toBe(false);
  });

  it("same client_request_id returns the first booking (double tap, also in parallel)", async () => {
    const c = await newCustomer();
    const key = uuidv7();
    const first = await book(c, { clientRequestId: key });
    const again = await book(c, { clientRequestId: key.toUpperCase() });
    expect(again).toEqual({ id: first.id, code: first.code, duplicate: true });

    const key2 = uuidv7();
    const [a, b] = await Promise.all([book(c, { clientRequestId: key2 }), book(c, { clientRequestId: key2 })]);
    expect(a.id).toBe(b.id);
    const rows = await db.select({ id: bookings.id }).from(bookings).where(and(eq(bookings.customerId, c.userId), eq(bookings.clientRequestId, key2)));
    expect(rows).toHaveLength(1);

    // Another customer may (by chance) use the same key.
    const other = await newCustomer();
    expect((await book(other, { clientRequestId: key })).id).not.toBe(first.id);
  });

  it("a client_request_id reused after 10 minutes is DUPLICATE_REQUEST", async () => {
    const c = await newCustomer();
    const key = uuidv7();
    const first = await book(c, { clientRequestId: key });
    await db.update(bookings).set({ createdAt: new Date(Date.now() - 11 * 60 * 1000) }).where(eq(bookings.id, first.id));
    await rejects(book(c, { clientRequestId: key }), "DUPLICATE_REQUEST");
  });

  it("rejects malformed input", async () => {
    const c = await newCustomer();
    await rejects(book(c, { categoryId: "ac" }), "VALIDATION");
    await rejects(book(c, { timeSlot: "08_09" }), "VALIDATION");
    await rejects(book(c, { issueNote: "x".repeat(501) }), "VALIDATION");
    await rejects(book(c, { issueTags: Array.from({ length: 11 }, (_, i) => `t${i}`) }), "VALIDATION");
  });
});

describe("cancelBooking (06 §7)", () => {
  it("customer cancels free while pending or assigned", async () => {
    const c = await newCustomer();
    for (const status of ["pending", "assigned"] as const) {
      const { id } = await book(c);
      await forceStatus(id, status);
      const result = await cancelBooking(c, id, "  Changed my   mind ");
      expect(result).toEqual({ id, status: "cancelled", cancellationFeePaise: 0, totalDuePaise: 0 });
      const b = await row(id);
      expect(b).toMatchObject({ status: "cancelled", cancelledBy: "customer", cancelReason: "Changed my mind", cancellationFeePaise: 0 });
      expect(b.cancelledAt).toBeInstanceOf(Date);
      expect((await events(id)).at(-1)).toMatchObject({ event: "cancelled", fromStatus: status, toStatus: "cancelled", actorType: "customer" });
      expect((await getBookingForCustomer(c, id)).startOtp).toBeNull();
    }
  });

  it("customer pays the late-cancel fee once the technician is on the way / arrived", async () => {
    const c = await newCustomer();
    for (const status of ["on_the_way", "arrived"] as const) {
      const { id } = await book(c);
      await forceStatus(id, status);
      const result = await cancelBooking(c, id, null);
      expect(result.cancellationFeePaise).toBe(4900);
      expect(result.totalDuePaise).toBe(4900);
      expect(await row(id)).toMatchObject({ cancellationFeePaise: 4900, totalDuePaise: 4900, cancelReason: null });
    }
    // The fee follows app_settings.late_cancel_fee_paise.
    await setSetting(admin, "late_cancel_fee_paise", 2900);
    const { id } = await book(c);
    await forceStatus(id, "arrived");
    expect((await cancelBooking(c, id)).cancellationFeePaise).toBe(2900);
    await db.delete(appSettings).where(eq(appSettings.key, "late_cancel_fee_paise"));
  });

  it("customer can't cancel from inspecting onward", async () => {
    const c = await newCustomer();
    for (const status of ["inspecting", "estimate_sent", "in_repair"] as const) {
      const { id } = await book(c);
      await forceStatus(id, status);
      await rejects(cancelBooking(c, id), "NOT_ALLOWED");
      expect((await row(id)).status).toBe(status);
    }
  });

  it("final bookings can't be cancelled by anyone", async () => {
    const c = await newCustomer();
    for (const status of ["completed", "cancelled"] as const) {
      const { id } = await book(c);
      await forceStatus(id, status);
      await rejects(cancelBooking(c, id), "INVALID_TRANSITION");
      await rejects(cancelBooking(admin, id, "ops"), "INVALID_TRANSITION");
    }
  });

  it("admin cancels any non-final booking, free, but must give a reason", async () => {
    const c = await newCustomer();
    const { id } = await book(c);
    await forceStatus(id, "in_repair");
    await rejects(cancelBooking(admin, id), "VALIDATION");
    await rejects(cancelBooking(admin, id, "   "), "VALIDATION");
    const result = await cancelBooking(admin, id, "Customer called, parts unavailable");
    expect(result.cancellationFeePaise).toBe(0);
    expect(await row(id)).toMatchObject({ status: "cancelled", cancelledBy: "admin", cancelReason: "Customer called, parts unavailable" });
    expect((await events(id)).at(-1)).toMatchObject({ actorType: "admin", actorId: admin.userId, fromStatus: "in_repair" });
  });

  it("others: another customer gets NOT_FOUND, a mechanic FORBIDDEN", async () => {
    const c = await newCustomer();
    const other = await newCustomer();
    const { id } = await book(c);
    await rejects(cancelBooking(other, id), "NOT_FOUND");
    await rejects(cancelBooking(c, uuidv7()), "NOT_FOUND");
    await forceStatus(id, "assigned");
    await rejects(cancelBooking(mechanic, id), "FORBIDDEN");
    expect((await row(id)).status).toBe("assigned");
  });

  it("two cancels at once: one wins, the other sees a final booking", async () => {
    const c = await newCustomer();
    const { id } = await book(c);
    const results = await Promise.allSettled([cancelBooking(c, id), cancelBooking(admin, id, "dup")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect((failed.reason as AppError).code).toBe("INVALID_TRANSITION");
    expect((await events(id)).filter((e) => e.event === "cancelled")).toHaveLength(1);
  });
});

describe("rescheduleBooking", () => {
  it("owner moves date/slot while pending or assigned; event records from → to", async () => {
    const c = await newCustomer();
    const { id } = await book(c);
    const newDate = addDays(todayIST(), 3);
    expect(await rescheduleBooking(c, id, { scheduledDate: newDate, timeSlot: "15_18" })).toEqual({
      id,
      scheduledDate: newDate,
      timeSlot: "15_18",
      status: "pending",
    });
    expect(await row(id)).toMatchObject({ scheduledDate: newDate, timeSlot: "15_18" });
    // Still pending: dispatch starts again for the new slot (P4-T07) — its round is logged after.
    const log = await events(id);
    expect(log.at(-1)?.event).toMatch(/^(offer_sent|dispatch_no_candidates)$/);
    expect(log.findLast((e) => e.event === "rescheduled")).toMatchObject({
      event: "rescheduled",
      actorType: "customer",
      payload: { from: { date: tomorrow(), slot: "09_12" }, to: { date: newDate, slot: "15_18" } },
    });

    await forceStatus(id, "assigned");
    await rescheduleBooking(c, id, { scheduledDate: newDate, timeSlot: "09_12" });
    expect(await row(id)).toMatchObject({ status: "assigned", mechanicId: mechanic.userId, timeSlot: "09_12" });
  });

  it("same date and slot is a no-op (no event)", async () => {
    const c = await newCustomer();
    const { id } = await book(c);
    const before = (await events(id)).length;
    await rescheduleBooking(c, id, { scheduledDate: tomorrow(), timeSlot: "09_12" });
    expect(await events(id)).toHaveLength(before);
  });

  it("not once the technician is on the way, nor on final bookings", async () => {
    const c = await newCustomer();
    for (const status of ["on_the_way", "arrived", "inspecting", "completed", "cancelled"] as const) {
      const { id } = await book(c);
      await forceStatus(id, status);
      await rejects(rescheduleBooking(c, id, { scheduledDate: addDays(todayIST(), 2), timeSlot: "12_15" }), "NOT_ALLOWED");
    }
  });

  it("the new slot follows the same rules as booking", async () => {
    const c = await newCustomer();
    const { id } = await book(c);
    await rejects(rescheduleBooking(c, id, { scheduledDate: addDays(todayIST(), 15), timeSlot: "09_12" }), "SLOT_UNAVAILABLE");
    await rejects(rescheduleBooking(c, id, { scheduledDate: addDays(todayIST(), -1), timeSlot: "09_12" }), "SLOT_UNAVAILABLE");
    await rejects(rescheduleBooking(c, id, { scheduledDate: tomorrow(), timeSlot: "18_20" }), "SLOT_UNAVAILABLE");
    const day = addDays(todayIST(), 2);
    await rejects(
      rescheduleBooking(c, id, { scheduledDate: day, timeSlot: "09_12" }, { now: new Date(`${day}T10:30:00+05:30`) }),
      "SLOT_UNAVAILABLE",
    );
    await rejects(rescheduleBooking(c, id, { scheduledDate: "soon", timeSlot: "09_12" }), "VALIDATION");
  });

  it("only the owner (customer role) may reschedule", async () => {
    const c = await newCustomer();
    const other = await newCustomer();
    const { id } = await book(c);
    const input = { scheduledDate: addDays(todayIST(), 2), timeSlot: "12_15" as const };
    await rejects(rescheduleBooking(other, id, input), "NOT_FOUND");
    await rejects(rescheduleBooking(admin, id, input), "FORBIDDEN");
    await rejects(rescheduleBooking(mechanic, id, input), "FORBIDDEN");
  });
});

describe("getActiveBookingForCustomer (home card, P2-T04)", () => {
  it("returns the newest open booking of the caller only", async () => {
    const c = await newCustomer();
    expect(await getActiveBookingForCustomer(c)).toBeNull();
    const older = await book(c);
    const newer = await book(c, { timeSlot: "12_15" }, new Date(Date.now() + 1000));
    expect((await getActiveBookingForCustomer(c))?.id).toBe(newer.id);
    await forceStatus(newer.id, "completed");
    expect((await getActiveBookingForCustomer(c))?.id).toBe(older.id);
    await cancelBooking(c, older.id);
    expect(await getActiveBookingForCustomer(c)).toBeNull();

    const other = await newCustomer();
    await book(c, { timeSlot: "15_18" });
    expect(await getActiveBookingForCustomer(other)).toBeNull();
  });
});
