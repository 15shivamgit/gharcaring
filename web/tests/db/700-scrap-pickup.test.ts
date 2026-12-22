import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, asc, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { appSettings, bookingEvents, bookingOtps, bookings, mechanicLedger, mechanics, notifications, payments, scrapOffers, serviceCategories } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { createAddress } from "@/lib/data/addresses";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getBookingForAdmin, getBookingForCustomer, getBookingForMechanic, getScrapWeigh } from "@/lib/data/bookings";
import { cancelBooking, createBooking } from "@/lib/services/bookings";
import { completeJob, recordPayment, reviseEstimate, submitEstimate } from "@/lib/services/jobs";
import { payScrapOffer, respondScrapOffer, submitScrapOffer } from "@/lib/services/scrap";
import { saveSettings } from "@/lib/services/settings";
import { getAllSettings } from "@/lib/data/settings";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P8-T18 (06 §16): scrap pickup — weigh → offer → accept → the partner pays the customer, and
// GharCare's margin on the partner's ledger. No fee, no late-cancel fee, no payment or invoice.

const db = requireDb();
const created: string[] = [];
const SLUG = `scrap-test-${uuidv7().slice(-8)}`;
const DAY = addDays(todayIST(), 1);
const RATES = [
  { key: "newspaper", en: "Newspaper", hi: "अख़बार", unit: "kg" as const, rate_paise: 1400, margin_paise: 200 },
  { key: "old_ac", en: "Old AC", hi: "पुराना AC", unit: "piece" as const, rate_paise: 250000, margin_paise: 25000 },
];

let scrapId: string;
let acId: string;
let m: Actor; // partner
let inHouse: Actor; // salaried technician
let c: Actor & { addressId: string };
let admin: Actor;

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function jobAt(status: BookingStatus, { mechanic = m, categoryId = scrapId, kind = "scrap" as "scrap" | "repair" } = {}) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `T${id.replace(/-/g, "").slice(-12)}`,
    customerId: c.userId,
    mechanicId: mechanic.userId,
    categoryId,
    serviceKind: kind,
    status,
    addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city: "Begusarai", pincode: "851134" },
    lat: 25.4182,
    lng: 86.1272,
    scheduledDate: DAY,
    timeSlot: "09_12",
    issueTags: [],
    inspectionFeePaise: 0,
    totalDuePaise: 0,
    createdBy: c.userId,
    flags: [],
  });
  await db.insert(bookingOtps).values({ bookingId: id, otp: "1234" });
  return id;
}

const booking = async (id: string) => (await db.select().from(bookings).where(eq(bookings.id, id)))[0]!;
const offersOf = (id: string) => db.select().from(scrapOffers).where(eq(scrapOffers.bookingId, id)).orderBy(asc(scrapOffers.id));
const ledgerOf = (id: string) => db.select().from(mechanicLedger).where(eq(mechanicLedger.bookingId, id));
const eventsOf = async (id: string) => (await db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, id)).orderBy(asc(bookingEvents.id))).map((e) => e.event);
const jobsDone = async (id: string) => (await db.select({ n: mechanics.jobsCompleted }).from(mechanics).where(eq(mechanics.id, id)))[0]!.n;
const weigh = { items: [{ key: "newspaper", qty: 12500 }, { key: "old_ac", qty: 1 }], note: "Dry paper only" };

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  scrapId = uuidv7();
  await db.insert(serviceCategories).values({
    id: scrapId,
    slug: SLUG,
    nameEn: "Scrap test",
    nameHi: "कबाड़ टेस्ट",
    descriptionEn: "Test",
    descriptionHi: "टेस्ट",
    icon: "scrap",
    inspectionFeePaise: 9900, // a stray fee is never charged on a scrap pickup
    commonIssues: [],
    rateCard: [],
    kind: "scrap",
    buyRates: RATES,
    isActive: true,
    sortOrder: 999,
  });
  m = await createTestMechanic("approved", [scrapId]);
  inHouse = await createTestMechanic("approved", [scrapId]);
  await db.update(mechanics).set({ employmentType: "in_house" }).where(eq(mechanics.id, inHouse.userId));
  const user = await createTestUser("customer");
  const address = await createAddress(user, { label: "Home", line1: "Ward 7", area: "Ulao", city: "Begusarai", pincode: "851134", lat: 25.4182, lng: 86.1272 });
  c = { ...user, addressId: address.id };
  admin = await createTestUser("admin");
  created.push(m.userId, inHouse.userId, c.userId, admin.userId);
});

afterAll(async () => {
  await db.delete(appSettings).where(eq(appSettings.key, "late_cancel_fee_next_booking"));
  await db.delete(appSettings).where(eq(appSettings.key, "late_cancel_fee_paise"));
  await deleteTestUsers(created);
  await db.delete(serviceCategories).where(eq(serviceCategories.id, scrapId));
  await closeDb();
});

describe("booking a scrap pickup", () => {
  it("copies the kind, charges no fee and never carries an unpaid late-cancel fee", async () => {
    await db.insert(appSettings).values({ key: "late_cancel_fee_next_booking", value: true }).onDuplicateKeyUpdate({ set: { value: true } });
    // An unpaid late-cancel fee from an earlier repair booking.
    const owedId = await jobAt("cancelled", { categoryId: acId, kind: "repair" });
    await db.update(bookings).set({ cancellationFeePaise: 4900, totalDuePaise: 4900, cancelledBy: "customer" }).where(eq(bookings.id, owedId));

    const { id } = await createBooking(c, { categoryId: scrapId, addressId: c.addressId, scheduledDate: DAY, timeSlot: "12_15", issueTags: [] });
    const row = await booking(id);
    expect(row).toMatchObject({ serviceKind: "scrap", inspectionFeePaise: 0, cancellationFeePaise: 0, totalDuePaise: 0 });
    expect((await booking(owedId)).feeCarriedTo).toBeNull();

    // Cancelling once the partner is on the way is still free.
    await db.update(bookings).set({ status: "on_the_way", mechanicId: m.userId }).where(eq(bookings.id, id));
    await cancelBooking(c, id, "changed_mind");
    expect(await booking(id)).toMatchObject({ status: "cancelled", cancellationFeePaise: 0, totalDuePaise: 0 });
    await db.delete(appSettings).where(eq(appSettings.key, "late_cancel_fee_next_booking"));
  });

  it("the late-cancel fee setting ignores a free scrap pickup's ₹0 fee", async () => {
    const s = await getAllSettings();
    await saveSettings(admin, { late_cancel_fee_paise: { from: s.late_cancel_fee_paise, to: 4900 } });
    expect((await getAllSettings()).late_cancel_fee_paise).toBe(4900);
  });
});

describe("weigh → offer → accept → pay", () => {
  it("guards: role, own job, status, kind, rates", async () => {
    const id = await jobAt("inspecting");
    await rejects(submitScrapOffer(c, id, weigh), "FORBIDDEN");
    await rejects(submitScrapOffer(inHouse, id, weigh), "NOT_FOUND");
    await rejects(submitScrapOffer(m, id, { items: [{ key: "gold", qty: 1 }] }), "SCRAP_INVALID");
    await rejects(submitScrapOffer(m, id, { items: [] }), "SCRAP_INVALID");
    await rejects(submitScrapOffer(m, id, { items: [{ key: "old_ac", qty: 101 }] }), "SCRAP_INVALID");
    // The repair steps don't apply to a scrap pickup, nor the scrap steps to a repair.
    await rejects(submitEstimate(m, id, { items: [{ kind: "labour", name: "x", amountPaise: 100 }] }), "NOT_ALLOWED");
    const repair = await jobAt("inspecting", { categoryId: acId, kind: "repair" });
    await rejects(submitScrapOffer(m, repair, weigh), "NOT_ALLOWED");
    const repairing = await jobAt("in_repair", { categoryId: acId, kind: "repair" });
    await rejects(payScrapOffer(m, repairing, "cash", 0), "NOT_ALLOWED");
    const scrapRepair = await jobAt("in_repair");
    await rejects(completeJob(m, scrapRepair, "cash", 0), "NOT_ALLOWED");
    const scrapDone = await jobAt("completed");
    await rejects(recordPayment(m, scrapDone, "cash", 0), "NOT_ALLOWED");
    await rejects(payScrapOffer(m, scrapRepair, "cash", 0), "NOT_FOUND"); // no accepted offer
    await rejects(payScrapOffer(m, scrapRepair, "card", 0), "VALIDATION");
  });

  it("the whole pickup: offer from the rates, a revision, accept, pay; the margin on the partner's ledger", async () => {
    const id = await jobAt("inspecting");
    const done = await jobsDone(m.userId);

    // The weigh screen: rates without GharCare's margin.
    const screen = await getScrapWeigh(m, id);
    expect(screen.rates[0]).toEqual({ key: "newspaper", en: "Newspaper", hi: "अख़बार", unit: "kg", rate_paise: 1400 });
    expect(screen.previous).toBeNull();

    const first = await submitScrapOffer(m, id, { items: [{ key: "newspaper", qty: 5000 }] });
    expect(first).toMatchObject({ status: "estimate_sent", totalPaise: 7000 });
    // Revise: the pending offer is superseded and the screen starts from it.
    await reviseEstimate(m, id);
    expect((await offersOf(id))[0]).toMatchObject({ status: "declined", respondedAt: null });
    expect((await getScrapWeigh(m, id)).previous).toEqual({ qty: { newspaper: 5000 }, note: null });

    const sent = await submitScrapOffer(m, id, weigh);
    expect(sent.totalPaise).toBe(267500);
    const [, offer] = await offersOf(id);
    expect(offer).toMatchObject({ status: "pending", totalPaise: 267500, marginPaise: 27500, note: "Dry paper only" });
    const notices = await db.select().from(notifications).where(and(eq(notifications.bookingId, id), eq(notifications.type, "scrap_offer")));
    expect(notices.map((n) => (n.params as { amountPaise?: number }).amountPaise).sort()).toEqual([267500, 7000]);

    // The customer sees the offer without margins; a stranger or the partner can't answer it.
    const seen = await getBookingForCustomer(c, id);
    expect(seen.scrapOffer).toMatchObject({ id: offer!.id, totalPaise: 267500, status: "pending" });
    expect(seen.scrapOffer!.items[0]).not.toHaveProperty("margin_paise");
    expect(seen.estimate).toBeNull();
    await rejects(respondScrapOffer(m, offer!.id, true), "FORBIDDEN");
    await rejects(respondScrapOffer(c, uuidv7(), true), "NOT_FOUND");
    await rejects(respondScrapOffer(c, first.offerId, true), "INVALID_TRANSITION"); // superseded

    expect(await respondScrapOffer(c, offer!.id, true)).toMatchObject({ status: "in_repair" });
    await rejects(payScrapOffer(m, id, "cash", 100), "PAYMENT_MISMATCH");
    const paid = await payScrapOffer(m, id, "upi_direct", 267500);
    expect(paid).toMatchObject({ status: "completed", amountPaise: 267500, method: "upi_direct", marginPaise: 27500 });

    expect(await booking(id)).toMatchObject({ status: "completed", paymentStatus: "unpaid", totalDuePaise: 0 });
    expect(await db.select().from(payments).where(eq(payments.bookingId, id))).toEqual([]);
    expect((await offersOf(id))[1]).toMatchObject({ status: "accepted", paidMethod: "upi_direct" });
    const ledger = await ledgerOf(id);
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ entryType: "scrap_margin", amountPaise: -27500, paymentId: null, note: "on 12.5 kg", mechanicId: m.userId });
    expect(await jobsDone(m.userId)).toBe(done + 1);
    expect(await eventsOf(id)).toEqual(["scrap_offer_sent", "estimate_revised", "scrap_offer_sent", "scrap_offer_accepted", "scrap_paid"]);
    const [slip] = await db.select().from(notifications).where(and(eq(notifications.bookingId, id), eq(notifications.type, "scrap_paid")));
    expect(slip?.params).toMatchObject({ amountPaise: 267500 });

    // The partner's and staff's views.
    expect((await getBookingForMechanic(m, id)).scrapOffer).toMatchObject({ paidMethod: "upi_direct" });
    const staff = await getBookingForAdmin(admin, id);
    expect(staff.scrapOffers.map((o) => o.marginPaise)).toEqual([27500, 1000]);
  });

  it("declined: completed with nothing paid; an in-house technician's pickup writes no ledger", async () => {
    const id = await jobAt("inspecting");
    const { offerId } = await submitScrapOffer(m, id, { items: [{ key: "old_ac", qty: 1 }] });
    expect(await respondScrapOffer(c, offerId, false, "Too low")).toMatchObject({ status: "completed" });
    expect(await ledgerOf(id)).toEqual([]);
    expect((await offersOf(id))[0]!.respondedAt).not.toBeNull();
    await rejects(respondScrapOffer(c, offerId, true), "INVALID_TRANSITION");

    const own = await jobAt("inspecting", { mechanic: inHouse });
    const o = await submitScrapOffer(inHouse, own, { items: [{ key: "old_ac", qty: 2 }] });
    await respondScrapOffer(c, o.offerId, true);
    await payScrapOffer(inHouse, own, "cash", 500000);
    expect(await ledgerOf(own)).toEqual([]);
  });
});
