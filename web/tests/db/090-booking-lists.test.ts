import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, requireDb } from "@/lib/db/client";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { createAddress } from "@/lib/data/addresses";
import { getBookingForCustomer, listOwnBookings } from "@/lib/data/bookings";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { cancelBooking, createBooking, rescheduleBooking } from "@/lib/services/bookings";
import { cancelReasonText } from "@/lib/bookings/cancel-reasons";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestUser, deleteTestUsers } from "./helpers";

// P2-T07: My bookings tabs + cursor pages, and what the customer's timeline gets from events.

const db = requireDb();
const created: string[] = [];
let alice: Actor;
let bob: Actor;
const ids: string[] = []; // alice's bookings, oldest first

beforeAll(async () => {
  await seedCatalog(db);
  const category = (await getActiveCategoryBySlug("ac-repair"))!;
  alice = await createTestUser("customer");
  bob = await createTestUser("customer");
  created.push(alice.userId, bob.userId);
  const address = await createAddress(alice, {
    label: "Home",
    line1: "Ward 7, Near Primary School",
    area: "Ulao",
    city: "Begusarai",
    pincode: "851134",
    lat: 25.4182,
    lng: 86.1272,
  });
  for (let i = 0; i < 5; i++) {
    const b = await createBooking(alice, {
      categoryId: category.id,
      addressId: address.id,
      scheduledDate: addDays(todayIST(), 1),
      timeSlot: "09_12",
      issueTags: ["Not cooling"],
    });
    ids.push(b.id);
  }
  await cancelBooking(alice, ids[0]!, cancelReasonText("mistake"));
  await cancelBooking(alice, ids[3]!, null);
});

afterAll(async () => {
  await deleteTestUsers(created);
  await closeDb();
});

describe("listOwnBookings", () => {
  it("splits active and past, newest first", async () => {
    const active = await listOwnBookings(alice, { tab: "active" });
    expect(active.items.map((b) => b.id)).toEqual([ids[4], ids[2], ids[1]]);
    expect(active.nextCursor).toBeNull();
    const past = await listOwnBookings(alice, { tab: "past" });
    expect(past.items.map((b) => b.id)).toEqual([ids[3], ids[0]]);
    expect(past.items.every((b) => b.status === "cancelled")).toBe(true);
  });

  it("pages with the cursor without repeats or gaps", async () => {
    const first = await listOwnBookings(alice, { tab: "active", limit: 2 });
    expect(first.items.map((b) => b.id)).toEqual([ids[4], ids[2]]);
    expect(first.nextCursor).toBe(ids[2]);
    const second = await listOwnBookings(alice, { tab: "active", limit: 2, cursor: first.nextCursor });
    expect(second.items.map((b) => b.id)).toEqual([ids[1]]);
    expect(second.nextCursor).toBeNull();
  });

  it("ignores a malformed cursor and never shows someone else's bookings", async () => {
    expect((await listOwnBookings(alice, { cursor: "' OR 1=1 --" })).items).toHaveLength(3);
    expect((await listOwnBookings(bob, { tab: "active" })).items).toEqual([]);
    expect((await listOwnBookings(bob, { tab: "past" })).items).toEqual([]);
  });
});

describe("customer timeline events", () => {
  it("a reschedule carries its new date + slot; other payloads stay hidden", async () => {
    const newDate = addDays(todayIST(), 2);
    await rescheduleBooking(alice, ids[1]!, { scheduledDate: newDate, timeSlot: "12_15" });
    const detail = await getBookingForCustomer(alice, ids[1]!);
    expect(detail.events.map((e) => e.event)).toEqual(["created", "rescheduled"]);
    expect(detail.events[1]!.rescheduledTo).toEqual({ date: newDate, slot: "12_15" });
    expect(detail.events.every((e) => !("payload" in e))).toBe(true);

    const cancelled = await getBookingForCustomer(alice, ids[0]!);
    expect(cancelled.cancelReason).toBe("Booked by mistake");
    expect(cancelled.events.at(-1)).toMatchObject({ event: "cancelled", toStatus: "cancelled" });
    expect(cancelled.events.at(-1)).not.toHaveProperty("rescheduledTo");
  });
});

describe("cancelReasonText", () => {
  it("stores the English text for known keys only", () => {
    expect(cancelReasonText("fixed")).toBe("The problem is fixed");
    expect(cancelReasonText("toString")).toBeNull();
    expect(cancelReasonText("anything I type")).toBeNull();
    expect(cancelReasonText(undefined)).toBeNull();
  });
});
