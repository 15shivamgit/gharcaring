import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { bookingEvents, bookings, notifications, profiles } from "@/lib/db/schema";
import type { BookingStatus, TimeSlot } from "@/lib/db/schema/enums";
import { addDays, slotStart } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getBookingForCustomer } from "@/lib/data/bookings";
import { getAdminDashboard } from "@/lib/data/admin-dashboard";
import { sendBookingReminders } from "@/lib/services/reminders";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P6-T05: the booking-reminders cron — an hour before the slot the customer and the technician
// are reminded, 30 min into it the admins hear of a journey not started; each once (event marker).

const db = requireDb();
const users: string[] = [];
const DAY = addDays(todayIST(), 9); // away from the other files' days
const MIN = 60_000;
const start = (slot: TimeSlot, date = DAY) => slotStart(date, slot).getTime();
const at = (ms: number) => new Date(ms);

let acId: string;
let c: Actor;
let m: Actor;
let admin: Actor;

async function booking(status: BookingStatus, { slot = "12_15" as TimeSlot, date = DAY, assignedAt = new Date(start(slot, date) - 3 * 60 * MIN), mechanic = true } = {}) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `R${id.replace(/-/g, "").slice(-12)}`,
    customerId: c.userId,
    mechanicId: mechanic ? m.userId : null,
    categoryId: acId,
    status,
    addressSnapshot: { label: "Home", line1: "Ward 12", area: "Ward 12", landmark: null, city: "Begusarai", pincode: "851101" },
    lat: 25.4,
    lng: 86.1,
    scheduledDate: date,
    timeSlot: slot,
    issueTags: ["Not cooling"],
    inspectionFeePaise: 19900,
    totalDuePaise: 19900,
    createdBy: c.userId,
    flags: [],
    assignedAt: mechanic ? assignedAt : null,
  });
  return id;
}

const markers = async (id: string) =>
  (await db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, id)).orderBy(bookingEvents.id)).map((e) => ({ event: e.event, actor: e.actorType, payload: e.payload }));
const noticesOf = async (id: string) =>
  (await db.select().from(notifications).where(eq(notifications.bookingId, id)).orderBy(notifications.id))
    .filter((n) => [c.userId, m.userId, admin.userId].includes(n.userId))
    .map((n) => ({ to: n.userId === c.userId ? "customer" : n.userId === m.userId ? "m" : "admin", type: n.type, params: n.params }))
    .sort((a, b) => a.to.localeCompare(b.to)); // ids made in the same millisecond aren't ordered

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  c = await createTestUser("customer");
  m = await createTestMechanic("approved", [acId]);
  admin = await createTestUser("admin");
  users.push(c.userId, m.userId, admin.userId);
  await db.update(profiles).set({ fullName: "Ravi Kumar" }).where(eq(profiles.id, m.userId));
});

afterAll(async () => {
  await deleteTestUsers(users);
  await closeDb();
});

describe("slot reminder", () => {
  it("an hour before the slot: one staff-only marker, the customer and the technician told — once", async () => {
    const id = await booking("assigned");
    const now = at(start("12_15") - 45 * MIN);
    const first = await sendBookingReminders({ now });
    expect(first.reminded).toBeGreaterThanOrEqual(1);
    expect(await markers(id)).toEqual([{ event: "slot_reminder", actor: "system", payload: { date: DAY, slot: "12_15" } }]);
    const told = await noticesOf(id);
    expect(told.map((n) => `${n.to}:${n.type}`)).toEqual(["customer:visit_reminder", "m:job_reminder"]);
    expect(told[0]!.params).toMatchObject({ slot: "12_15", date: DAY, area: "Ward 12", name: "Ravi Kumar", service_en: "AC Repair" });

    // Later runs in the same hour, and the alert job of another slot, add nothing.
    await sendBookingReminders({ now: at(start("12_15") - 20 * MIN) });
    await sendBookingReminders({ now: at(start("12_15") - 1 * MIN) });
    expect(await markers(id)).toHaveLength(1);
    expect(await noticesOf(id)).toHaveLength(2);

    // Staff only: not in the customer's timeline.
    const seen = await getBookingForCustomer(c, id);
    expect(seen.events.map((e) => e.event)).not.toContain("slot_reminder");
  });

  it("not for: other slots or days, before the hour, a journey started, no technician, assigned within the hour", async () => {
    const otherSlot = await booking("assigned", { slot: "15_18" });
    const otherDay = await booking("assigned", { date: addDays(DAY, 1) });
    const onTheWay = await booking("on_the_way");
    const pending = await booking("pending", { mechanic: false });
    const late = await booking("assigned", { assignedAt: new Date(start("12_15") - 30 * MIN) });
    const early = await booking("assigned");
    await sendBookingReminders({ now: at(start("12_15") - 61 * MIN) }); // not yet
    expect(await markers(early)).toEqual([]);
    await sendBookingReminders({ now: at(start("12_15") - 10 * MIN) });
    for (const id of [otherSlot, otherDay, onTheWay, pending, late]) expect(await markers(id)).toEqual([]);
    expect((await markers(early)).map((e) => e.event)).toEqual(["slot_reminder"]);
    // The slot has started: no reminder any more.
    const missed = await booking("assigned");
    await sendBookingReminders({ now: at(start("12_15") + 5 * MIN) });
    expect(await markers(missed)).toEqual([]);
  });

  it("a rescheduled booking is due again for its new slot", async () => {
    const id = await booking("assigned", { slot: "09_12" });
    await sendBookingReminders({ now: at(start("09_12") - 30 * MIN) });
    await db.update(bookings).set({ timeSlot: "15_18" }).where(eq(bookings.id, id));
    await sendBookingReminders({ now: at(start("15_18") - 30 * MIN) });
    expect((await markers(id)).map((e) => e.payload)).toEqual([
      { date: DAY, slot: "09_12" },
      { date: DAY, slot: "15_18" },
    ]);
    expect((await noticesOf(id)).filter((n) => n.to === "customer")).toHaveLength(2);
  });

  it("two runs at once send it once", async () => {
    const id = await booking("assigned", { slot: "18_20" });
    const now = at(start("18_20") - 30 * MIN);
    await Promise.all([sendBookingReminders({ now }), sendBookingReminders({ now }), sendBookingReminders({ now })]);
    expect(await markers(id)).toHaveLength(1);
    expect(await noticesOf(id)).toHaveLength(2);
  });
});

describe("not started alert", () => {
  it("30 min into the slot, still assigned: every admin told once, with the minutes; a journey started is left alone", async () => {
    const id = await booking("assigned", { slot: "15_18" });
    const moving = await booking("on_the_way", { slot: "15_18" });
    await sendBookingReminders({ now: at(start("15_18") + 29 * MIN) }); // not yet
    expect(await markers(id)).toEqual([]);

    const result = await sendBookingReminders({ now: at(start("15_18") + 40 * MIN) });
    expect(result.alerted).toBeGreaterThanOrEqual(1);
    expect(await markers(id)).toEqual([{ event: "not_started_alert", actor: "system", payload: { date: DAY, slot: "15_18", minutesLate: 40 } }]);
    const told = await noticesOf(id);
    expect(told.map((n) => `${n.to}:${n.type}`)).toEqual(["admin:job_not_started"]);
    expect(told[0]!.params).toMatchObject({ minutes: 40, slot: "15_18", name: "Ravi Kumar" });
    expect(await markers(moving)).toEqual([]);

    await sendBookingReminders({ now: at(start("15_18") + 55 * MIN) });
    expect(await markers(id)).toHaveLength(1);

    // The dashboard's activity: the alert shows, a reminder marker (newer still) doesn't.
    const evening = await booking("assigned", { slot: "18_20" });
    await sendBookingReminders({ now: at(start("18_20") - 50 * MIN) });
    expect((await markers(evening)).map((e) => e.event)).toEqual(["slot_reminder"]);
    const activity = (await getAdminDashboard(admin)).recentEvents.map((e) => e.event);
    expect(activity).toContain("not_started_alert");
    expect(activity).not.toContain("slot_reminder");
  });

  it("the slot is over: no alert any more", async () => {
    const id = await booking("assigned", { slot: "09_12" });
    await sendBookingReminders({ now: at(start("09_12") + 3 * 60 * MIN) });
    expect((await markers(id)).map((e) => e.event)).not.toContain("not_started_alert");
  });
});
