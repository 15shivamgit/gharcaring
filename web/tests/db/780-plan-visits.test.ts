import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { adminAuditLog, appSettings, bookingEvents, bookings, customerPlans, invoices, mechanicLedger, mechanics, plans } from "@/lib/db/schema";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { createAddress } from "@/lib/data/addresses";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { findCallerByPhone } from "@/lib/data/admin-customers";
import { usablePlansForService } from "@/lib/data/plan-visits";
import { getBookingForAdmin, getBookingForMechanic } from "@/lib/data/bookings";
import { savePlan } from "@/lib/services/plans";
import { sellPlan } from "@/lib/services/plan-purchases";
import { cancelBooking, createBooking, rescheduleBooking } from "@/lib/services/bookings";
import { adminCreateBooking } from "@/lib/services/assisted-booking";
import { completeJob, finishPlanVisit, recordPayment, respondEstimate, submitEstimate } from "@/lib/services/jobs";
import { postJobLedger } from "@/lib/services/ledger";
import { saveCoupon } from "@/lib/services/coupons";
import { planReceiptNo } from "@/lib/plans/purchase";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// P9-T09 (06 §18.3): a plan visit — booked with no visit fee (app and phone), a visit used and given
// back, the refusals, the reschedule limit, finishing with nothing to repair, and the ledger's plan pay.

const db = requireDb();
const created: string[] = [];
const planIds: string[] = [];
const TAG = uuidv7().replace(/-/g, "").slice(-6).toUpperCase();
const DAY = addDays(todayIST(), 1);
const PAY = 15_000;

let acId: string;
let fridgeId: string;
let acFee: number;
let acPlan: string;
let m: Actor;
let agent: Actor;
let manager: Actor;

type Customer = Actor & { phone: string; home: string; other: string; cp: string };

async function rejects(p: Promise<unknown>, want: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === want);
}

/** A customer with two homes and an active 2-visit AC plan (sold by phone) at the first. */
async function customer(): Promise<Customer> {
  const user = await createTestUser("customer");
  created.push(user.userId);
  const at = { city: "Begusarai", pincode: "851134", lat: 25.4182, lng: 86.1272 };
  const home = await createAddress(user, { label: "Home", line1: "Ward 7", area: "Ulao", ...at });
  const other = await createAddress(user, { label: "Shop", line1: "Ward 8", area: "Ulao", ...at });
  const { id } = await sellPlan(agent, user.userId, { planId: acPlan, addressId: home.id, method: "cash" });
  return { ...user, home: home.id, other: other.id, cp: id };
}

type Over = { customerPlanId?: string | null; couponCode?: string | null; addressId?: string; categoryId?: string; scheduledDate?: string; timeSlot?: "09_12" | "12_15" | "15_18"; clientRequestId?: string };
const book = (c: Customer, over: Over = {}) =>
  createBooking(c, { categoryId: acId, addressId: c.home, scheduledDate: DAY, timeSlot: "12_15", issueTags: [], customerPlanId: c.cp, ...over });
const booking = async (id: string) => (await db.select().from(bookings).where(eq(bookings.id, id)))[0]!;
const used = async (cp: string) => (await db.select({ n: customerPlans.visitsUsed }).from(customerPlans).where(eq(customerPlans.id, cp)))[0]!.n;
const ledgerOf = async (id: string) =>
  Object.fromEntries((await db.select().from(mechanicLedger).where(eq(mechanicLedger.bookingId, id))).map((e) => [e.entryType, e.amountPaise]));
const atInspecting = (id: string, mechanicId = m.userId) =>
  db.update(bookings).set({ status: "inspecting", mechanicId, startedAt: new Date() }).where(eq(bookings.id, id));
const percentOf = async (id: string) => {
  const [row] = await db.select({ note: mechanicLedger.note }).from(mechanicLedger).where(and(eq(mechanicLedger.bookingId, id), eq(mechanicLedger.entryType, "commission")));
  return Number(row!.note!.replace("%", ""));
};
const eventOf = async (id: string, event: string) =>
  (await db.select().from(bookingEvents).where(and(eq(bookingEvents.bookingId, id), eq(bookingEvents.event, event))))[0];

beforeAll(async () => {
  await seedCatalog(db);
  const ac = (await getActiveCategoryBySlug("ac-repair"))!;
  acId = ac.id;
  acFee = ac.inspectionFeePaise;
  fridgeId = (await getActiveCategoryBySlug("fridge-repair"))!.id;
  manager = await createTestStaff("ops_manager");
  agent = await createTestStaff("ops_agent", ["Begusarai"]);
  m = await createTestMechanic("approved", [acId]);
  created.push(manager.userId, agent.userId, m.userId);
  const { id } = await savePlan(manager, null, {
    nameEn: `AC visit ${TAG}`,
    nameHi: `AC visit ${TAG}`,
    summaryEn: "",
    summaryHi: "",
    categoryId: acId,
    visits: 2,
    months: 12,
    pricePaise: 99_900,
    technicianPayPaise: PAY,
    sortOrder: 900,
    active: true,
  });
  planIds.push(id);
  acPlan = id;
});

afterAll(async () => {
  // Bookings (deleted with the users) point at the purchases (ON DELETE restrict): users first.
  await db.delete(appSettings).where(eq(appSettings.key, "late_cancel_fee_next_booking"));
  await deleteTestUsers(created);
  await db.delete(customerPlans).where(inArray(customerPlans.planId, planIds));
  await db.delete(adminAuditLog).where(inArray(adminAuditLog.targetId, planIds));
  await db.delete(plans).where(inArray(plans.id, planIds));
  await closeDb();
});

describe("booking a plan visit (createBooking)", () => {
  it("no visit fee, a visit used, the plan on the created event; the wizard read counts it", async () => {
    const c = await customer();
    expect((await usablePlansForService(c, acId))[c.home]).toMatchObject({ customerPlanId: c.cp, visits: 2, visitsUsed: 0 });
    expect(await usablePlansForService(c, fridgeId)).toEqual({});
    await rejects(usablePlansForService(agent, acId), "FORBIDDEN");

    const { id } = await book(c);
    expect(await booking(id)).toMatchObject({ customerPlanId: c.cp, inspectionFeePaise: 0, totalDuePaise: 0, couponId: null, discountPaise: 0 });
    expect(await used(c.cp)).toBe(1);
    expect((await eventOf(id, "created"))?.payload).toMatchObject({ customerPlanId: c.cp, plan: planReceiptNo(c.cp) });

    // An ordinary booking alongside: the usual fee, no visit used.
    const plain = await book(c, { customerPlanId: null, timeSlot: "15_18" });
    expect(await booking(plain.id)).toMatchObject({ customerPlanId: null, inspectionFeePaise: acFee });
    expect(await used(c.cp)).toBe(1);

    // The last visit, then none left (and the wizard stops offering it).
    await book(c, { scheduledDate: addDays(DAY, 1) });
    expect(await used(c.cp)).toBe(2);
    await rejects(book(c, { scheduledDate: addDays(DAY, 2) }), "PLAN_NO_VISITS");
    expect(await usablePlansForService(c, acId)).toEqual({});
  });

  it("refused: with a coupon, another home or service, someone else's plan, a plan not active or past its last day", async () => {
    const c = await customer();
    await saveCoupon(manager, null, {
      code: `PLAN${TAG}`,
      kind: "flat",
      value: 5_000,
      maxDiscountPaise: null,
      categoryIds: [],
      validFrom: null,
      validUntil: null,
      maxUses: null,
      firstBookingOnly: false,
      note: null,
      active: true,
    });
    await rejects(book(c, { couponCode: `PLAN${TAG}` }), "PLAN_WITH_COUPON");
    await rejects(book(c, { addressId: c.other }), "PLAN_NOT_USABLE");
    await rejects(book(c, { categoryId: fridgeId }), "PLAN_NOT_USABLE");
    await rejects(book(c, { customerPlanId: uuidv7() }), "PLAN_NOT_USABLE");
    const someoneElse = await customer();
    await rejects(book(c, { customerPlanId: someoneElse.cp }), "PLAN_NOT_USABLE");

    await db.update(customerPlans).set({ endsOn: DAY }).where(eq(customerPlans.id, c.cp));
    await rejects(book(c, { scheduledDate: addDays(DAY, 1) }), "PLAN_AFTER_END");
    await db.update(customerPlans).set({ endsOn: addDays(todayIST(), -1) }).where(eq(customerPlans.id, c.cp));
    await rejects(book(c), "PLAN_NOT_USABLE");
    await db.update(customerPlans).set({ endsOn: addDays(DAY, 300) }).where(eq(customerPlans.id, c.cp));
    for (const status of ["pending", "expired", "cancelled"] as const) {
      await db.update(customerPlans).set({ status }).where(eq(customerPlans.id, c.cp));
      await rejects(book(c), "PLAN_NOT_USABLE");
    }
    expect(await used(c.cp)).toBe(0);
    await db.update(customerPlans).set({ status: "active" }).where(eq(customerPlans.id, c.cp));
    // No coupon is kept on the refused bookings either: none was made.
    expect((await db.select().from(bookings).where(eq(bookings.customerId, c.userId))).length).toBe(0);
  });

  it("a double tap (same request id) makes one booking and uses one visit", async () => {
    const c = await customer();
    const key = uuidv7();
    const first = await book(c, { clientRequestId: key });
    const again = await book(c, { clientRequestId: key });
    expect(again.id).toBe(first.id);
    expect(await used(c.cp)).toBe(1);
    const key2 = uuidv7();
    const [a, b] = await Promise.all([book(c, { clientRequestId: key2, timeSlot: "15_18" }), book(c, { clientRequestId: key2, timeSlot: "15_18" })]);
    expect(a.id).toBe(b.id);
    expect(await used(c.cp)).toBe(2);
  });

  it("two bookings racing for the last visit: one wins", async () => {
    const c = await customer();
    await db.update(customerPlans).set({ visitsUsed: 1 }).where(eq(customerPlans.id, c.cp));
    const results = await Promise.allSettled([book(c), book(c, { scheduledDate: addDays(DAY, 1) })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(lost.reason).toBeInstanceOf(AppError);
    expect((lost.reason as AppError).code).toBe("PLAN_NO_VISITS");
    expect(await used(c.cp)).toBe(2);
  });

  it("can't be rescheduled past the plan's last day", async () => {
    const c = await customer();
    await db.update(customerPlans).set({ endsOn: addDays(DAY, 1) }).where(eq(customerPlans.id, c.cp));
    const { id } = await book(c);
    await rejects(rescheduleBooking(c, id, { scheduledDate: addDays(DAY, 2), timeSlot: "09_12" }), "PLAN_AFTER_END");
    await rescheduleBooking(c, id, { scheduledDate: addDays(DAY, 1), timeSlot: "09_12" });
    expect((await booking(id)).scheduledDate).toBe(addDays(DAY, 1));
  });
});

describe("cancelling a plan visit", () => {
  it("before the start OTP the visit goes back (a late cancel still pays the fee); after it, staff cancelling keeps it used", async () => {
    const c = await customer();
    const early = await book(c);
    expect(await used(c.cp)).toBe(1);
    await cancelBooking(c, early.id, "changed_mind");
    expect(await used(c.cp)).toBe(0);
    expect((await eventOf(early.id, "cancelled"))?.payload).toMatchObject({ planVisitReturned: true });

    // On the way: the late-cancel fee applies and the visit still goes back.
    const late = await book(c);
    await db.update(bookings).set({ status: "on_the_way", mechanicId: m.userId }).where(eq(bookings.id, late.id));
    const done = await cancelBooking(c, late.id, "changed_mind");
    expect(done.cancellationFeePaise).toBeGreaterThan(0);
    expect(await used(c.cp)).toBe(0);
    // The technician's page no longer promises the plan pay.
    expect((await getBookingForMechanic(m, late.id)).plan).toEqual({ receiptNo: planReceiptNo(c.cp), payPaise: null });
    // Its late fee paid later never pays the technician the plan visit.
    const cancelled = await booking(late.id);
    expect(await db.transaction((tx) => postJobLedger(tx, cancelled, { id: uuidv7(), amountPaise: 0, paidTo: "company" }, new Date()))).toBe(0);

    // Started: staff cancel, the visit stays used; never below 0.
    const started = await book(c);
    await atInspecting(started.id);
    await cancelBooking(agent, started.id, "Customer asked by phone");
    expect(await used(c.cp)).toBe(1);
    expect((await eventOf(started.id, "cancelled"))?.payload).not.toHaveProperty("planVisitReturned");
    const zero = await book(c);
    await db.update(customerPlans).set({ visitsUsed: 0 }).where(eq(customerPlans.id, c.cp));
    await cancelBooking(c, zero.id, "changed_mind");
    expect(await used(c.cp)).toBe(0);
  });
});

describe("staff phone booking (adminCreateBooking)", () => {
  it("uses the plan at a saved home; the caller lookup lists it in the staff member's cities", async () => {
    const c = await customer();
    const caller = await findCallerByPhone(agent, c.phone);
    expect(caller.found && caller.plans.map((p) => [p.customerPlanId, p.addressId])).toEqual([[c.cp, c.home]]);
    const patna = await createTestStaff("ops_agent", ["Patna"]);
    created.push(patna.userId);
    const far = await findCallerByPhone(patna, c.phone);
    expect(far.found && far.plans).toEqual([]);

    const input = { phone: c.phone, fullName: "Ramesh Kumar", verbalConsent: true, categoryId: acId, scheduledDate: DAY, timeSlot: "15_18", issueTags: [], source: "phone" } as const;
    await rejects(adminCreateBooking(agent, { ...input, addressId: c.other, customerPlanId: c.cp } as never), "PLAN_NOT_USABLE");
    const made = await adminCreateBooking(agent, { ...input, addressId: c.home, customerPlanId: c.cp } as never);
    expect(await booking(made.id)).toMatchObject({ customerPlanId: c.cp, inspectionFeePaise: 0, source: "phone" });
    expect(await used(c.cp)).toBe(1);
    const admin = await getBookingForAdmin(agent, made.id);
    expect(admin.plan).toEqual({ receiptNo: planReceiptNo(c.cp), nameEn: `AC visit ${TAG}`, nameHi: `AC visit ${TAG}`, technicianPayPaise: PAY });
  });
});

describe("completing a plan visit: payment, ledger and invoice", () => {
  it("a repair paid in cash: plan pay next to the usual entries, commission on the repair only", async () => {
    const c = await customer();
    const { id } = await book(c);
    await atInspecting(id);
    const detail = await getBookingForMechanic(m, id);
    expect(detail.plan).toEqual({ receiptNo: planReceiptNo(c.cp), payPaise: PAY });
    const sent = await submitEstimate(m, id, { items: [{ kind: "labour", name: "Gas refill", amountPaise: 150_000 }] });
    await respondEstimate(c, sent.estimateId, true);
    expect(await booking(id)).toMatchObject({ status: "in_repair", totalDuePaise: 150_000 });
    await completeJob(m, id, "cash", 150_000);
    const commission = Math.round((150_000 * (await percentOf(id))) / 100);
    expect(await ledgerOf(id)).toEqual({ job_earning: 150_000, plan_visit: PAY, commission: -commission, collected: -150_000 });
    const [entry] = await db.select().from(mechanicLedger).where(and(eq(mechanicLedger.bookingId, id), eq(mechanicLedger.entryType, "plan_visit")));
    expect(entry!.note).toBe(planReceiptNo(c.cp));
    const [invoice] = await db.select().from(invoices).where(eq(invoices.bookingId, id));
    expect(invoice!.details.lines[0]).toEqual({ kind: "inspection", label: null, text: planReceiptNo(c.cp), amount_paise: 0 });
  });

  it("a rejected estimate: ₹0 recorded, only the plan pay", async () => {
    const c = await customer();
    const { id } = await book(c);
    await atInspecting(id);
    const sent = await submitEstimate(m, id, { items: [{ kind: "labour", name: "Coil", amountPaise: 80_000 }] });
    await respondEstimate(c, sent.estimateId, false);
    expect(await booking(id)).toMatchObject({ status: "completed", totalDuePaise: 0, paymentStatus: "unpaid" });
    await recordPayment(m, id, "cash", 0);
    expect(await ledgerOf(id)).toEqual({ plan_visit: PAY });
  });

  it("Finish visit — nothing to repair: from inspecting, completed and paid, plan pay and a ₹0 invoice", async () => {
    const c = await customer();
    const { id } = await book(c);
    await rejects(finishPlanVisit(m, id, "cash", 0), "NOT_FOUND"); // not their job yet
    await atInspecting(id);
    await rejects(finishPlanVisit(c, id, "cash", 0), "FORBIDDEN");
    await rejects(finishPlanVisit(m, id, "cash", 100), "PAYMENT_MISMATCH");
    await rejects(finishPlanVisit(m, id, "razorpay", 0), "VALIDATION");
    const done = await finishPlanVisit(m, id, "cash", 0);
    expect(done).toMatchObject({ id, status: "completed", method: "cash", amountPaise: 0 });
    expect(await booking(id)).toMatchObject({ status: "completed", paymentStatus: "paid", completedAt: expect.any(Date) });
    expect((await eventOf(id, "completed"))?.payload).toMatchObject({ planVisit: true });
    expect(await ledgerOf(id)).toEqual({ plan_visit: PAY });
    const [invoice] = await db.select().from(invoices).where(eq(invoices.bookingId, id));
    expect(invoice!.amountPaise).toBe(0);
    await rejects(finishPlanVisit(m, id, "cash", 0), "INVALID_TRANSITION");

    // Not a plan visit: refused.
    const plain = await book(c, { customerPlanId: null });
    await atInspecting(plain.id);
    await rejects(finishPlanVisit(m, plain.id, "cash", acFee), "INVALID_TRANSITION");
  });

  it("an unpaid late-cancel fee rides on a plan visit: collected at Finish visit, plan pay still credited", async () => {
    await db.insert(appSettings).values({ key: "late_cancel_fee_next_booking", value: true }).onDuplicateKeyUpdate({ set: { value: true } });
    try {
      const c = await customer();
      const owed = await book(c, { customerPlanId: null });
      await db.update(bookings).set({ status: "cancelled", cancellationFeePaise: 4_900, totalDuePaise: 4_900, cancelledBy: "customer" }).where(eq(bookings.id, owed.id));
      const { id } = await book(c);
      expect(await booking(id)).toMatchObject({ customerPlanId: c.cp, inspectionFeePaise: 0, totalDuePaise: 4_900 });
      expect((await booking(owed.id)).feeCarriedTo).toBe(id);
      await atInspecting(id);
      await rejects(finishPlanVisit(m, id, "cash", 0), "PAYMENT_MISMATCH");
      await finishPlanVisit(m, id, "cash", 4_900);
      expect(await booking(id)).toMatchObject({ status: "completed", paymentStatus: "paid" });
      expect(await ledgerOf(id)).toMatchObject({ plan_visit: PAY, collected: -4_900 });
    } finally {
      await db.delete(appSettings).where(eq(appSettings.key, "late_cancel_fee_next_booking"));
    }
  });

  it("an in-house technician gets no entries (and sees no pay)", async () => {
    const c = await customer();
    const staffTech = await createTestMechanic("approved", [acId]);
    created.push(staffTech.userId);
    await db.update(mechanics).set({ employmentType: "in_house" }).where(eq(mechanics.id, staffTech.userId));
    const { id } = await book(c);
    await atInspecting(id, staffTech.userId);
    expect((await getBookingForMechanic(staffTech, id)).plan).toEqual({ receiptNo: planReceiptNo(c.cp), payPaise: null });
    await finishPlanVisit(staffTech, id, "cash", 0);
    expect(await ledgerOf(id)).toEqual({});
  });
});
