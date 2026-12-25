import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { asc, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { bookingEvents, bookingOtps, bookings, estimates, mechanics, payments, serviceCategories, type RateCardItem } from "@/lib/db/schema";
import { bookingStatuses, type BookingStatus } from "@/lib/db/schema/enums";
import { TRANSITIONS } from "@/lib/bookings/state";
import { JOURNEY_LEAD_MS } from "@/lib/bookings/job-rules";
import { addDays, slotStart } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getBookingForCustomer } from "@/lib/data/bookings";
import {
  completeJob,
  markArrived,
  recordPayment,
  respondEstimate,
  reviseEstimate,
  startJourney,
  submitEstimate,
  verifyStartOtp,
} from "@/lib/services/jobs";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P3-T07: the job state machine (06-module-booking §2, §5, §6) — every job action from every status,
// then each path end to end with its guards, timestamps, events, flags and money.

const db = requireDb();
const created: string[] = [];
const PIN = { lat: 25.4182, lng: 86.1272 };
const OTP = "4826";
const DAY = addDays(todayIST(), 1);
const SLOT_START = slotStart(DAY, "09_12");

let acId: string;
let fee: number;
let rate: RateCardItem; // a real item from the AC rate card
let m: Actor; // the assigned mechanic
let other: Actor; // another approved mechanic
let c: Actor; // the booking's customer
let stranger: Actor; // another customer

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

/** A booking already in `status`, assigned to `m` (inserted directly: the matrix needs ~80). */
async function bookingAt(status: BookingStatus, extra: Partial<typeof bookings.$inferInsert> = {}) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `T${id.replace(/-/g, "").slice(-12)}`,
    customerId: c.userId,
    mechanicId: m.userId,
    categoryId: acId,
    status,
    addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city: "Begusarai", pincode: "851134" },
    lat: PIN.lat,
    lng: PIN.lng,
    scheduledDate: DAY,
    timeSlot: "09_12",
    issueTags: ["Not cooling"],
    inspectionFeePaise: fee,
    totalDuePaise: fee,
    createdBy: c.userId,
    flags: [],
    ...extra,
  });
  await db.insert(bookingOtps).values({ bookingId: id, otp: OTP });
  return id;
}

async function pendingEstimate(bookingId: string, totalPaise = 50000) {
  const id = uuidv7();
  await db.insert(estimates).values({
    id,
    bookingId,
    items: [{ kind: "labour", name: "Repair", amount_paise: totalPaise, key: null, above_range: false }],
    totalPaise,
    status: "pending",
  });
  return id;
}

const booking = async (id: string) => (await db.select().from(bookings).where(eq(bookings.id, id)))[0]!;
const estimate = async (id: string) => (await db.select().from(estimates).where(eq(estimates.id, id)))[0]!;
const otpRow = async (id: string) => (await db.select().from(bookingOtps).where(eq(bookingOtps.bookingId, id)))[0]!;
const eventsOf = (id: string) =>
  db
    .select({ event: bookingEvents.event, from: bookingEvents.fromStatus, to: bookingEvents.toStatus, actor: bookingEvents.actorType, payload: bookingEvents.payload })
    .from(bookingEvents)
    .where(eq(bookingEvents.bookingId, id))
    .orderBy(asc(bookingEvents.id));
const jobsCompleted = async (id: string) => (await db.select({ n: mechanics.jobsCompleted }).from(mechanics).where(eq(mechanics.id, id)))[0]!.n;
const paymentsOf = (id: string) => db.select().from(payments).where(eq(payments.bookingId, id));
const labour = (amountPaise: number) => ({ kind: "labour" as const, name: "Repair work", amountPaise });

beforeAll(async () => {
  await seedCatalog(db);
  const ac = (await getActiveCategoryBySlug("ac-repair"))!;
  acId = ac.id;
  fee = ac.inspectionFeePaise;
  const [row] = await db.select({ card: serviceCategories.rateCard }).from(serviceCategories).where(eq(serviceCategories.id, acId));
  rate = row!.card[0]!;
  m = await createTestMechanic("approved", [acId]);
  other = await createTestMechanic("approved", [acId]);
  c = await createTestUser("customer");
  stranger = await createTestUser("customer");
  created.push(m.userId, other.userId, c.userId, stranger.userId);
});

afterAll(async () => {
  await deleteTestUsers(created);
  await closeDb();
});

// ── The matrix ────────────────────────────────────────────────────────────────

type Action = {
  name: string;
  from: BookingStatus;
  to: BookingStatus;
  event: string;
  needsEstimate?: boolean;
  run: (x: { id: string; estimateId: string | null }) => Promise<unknown>;
};

const ACTIONS: Action[] = [
  { name: "startJourney", from: "assigned", to: "on_the_way", event: "journey_started", run: ({ id }) => startJourney(m, id, { now: SLOT_START }) },
  { name: "markArrived", from: "on_the_way", to: "arrived", event: "arrived", run: ({ id }) => markArrived(m, id, PIN) },
  { name: "verifyStartOtp", from: "arrived", to: "inspecting", event: "otp_verified", run: ({ id }) => verifyStartOtp(m, id, OTP) },
  { name: "submitEstimate", from: "inspecting", to: "estimate_sent", event: "estimate_submitted", run: ({ id }) => submitEstimate(m, id, { items: [labour(50000)] }) },
  { name: "reviseEstimate", from: "estimate_sent", to: "inspecting", event: "estimate_revised", needsEstimate: true, run: ({ id }) => reviseEstimate(m, id) },
  {
    name: "respondEstimate(approve)",
    from: "estimate_sent",
    to: "in_repair",
    event: "estimate_approved",
    needsEstimate: true,
    run: ({ estimateId }) => respondEstimate(c, estimateId!, true),
  },
  {
    name: "respondEstimate(reject)",
    from: "estimate_sent",
    to: "completed",
    event: "estimate_rejected",
    needsEstimate: true,
    run: ({ estimateId }) => respondEstimate(c, estimateId!, false),
  },
  { name: "completeJob", from: "in_repair", to: "completed", event: "completed", run: ({ id }) => completeJob(m, id, "cash", fee) },
  { name: "recordPayment", from: "completed", to: "completed", event: "payment_recorded", run: ({ id }) => recordPayment(m, id, "upi_direct", fee) },
];

describe("transition matrix (06 §2)", () => {
  for (const action of ACTIONS) {
    it(`${action.name} works only from ${action.from}`, async () => {
      for (const status of bookingStatuses) {
        const id = await bookingAt(status);
        const estimateId = action.needsEstimate ? await pendingEstimate(id) : null;
        if (status === action.from) {
          await action.run({ id, estimateId });
          expect((await booking(id)).status, `${action.name} from ${status}`).toBe(action.to);
          const moved = action.from !== action.to;
          expect(await eventsOf(id)).toContainEqual(
            expect.objectContaining({ event: action.event, from: moved ? action.from : null, to: moved ? action.to : null }),
          );
        } else {
          await rejects(action.run({ id, estimateId }), "INVALID_TRANSITION");
          expect((await booking(id)).status, `${action.name} from ${status}`).toBe(status);
          expect(await eventsOf(id)).toEqual([]);
        }
      }
    });
  }

  it("each job action is an edge of the state machine, and every edge has a service", () => {
    for (const a of ACTIONS) if (a.from !== a.to) expect(TRANSITIONS[a.from]).toContain(a.to);
    // Edges owned elsewhere: createBooking/adminAssign/adminUnassign/cancelBooking (060, 110 tests);
    // finishPlanVisit, plan visits only (780).
    const elsewhere = new Set(["pending>assigned", "assigned>pending", "inspecting>completed", ...bookingStatuses.map((s) => `${s}>cancelled`)]);
    const here = new Set(ACTIONS.map((a) => `${a.from}>${a.to}`));
    for (const [from, tos] of Object.entries(TRANSITIONS)) {
      for (const to of tos) expect(here.has(`${from}>${to}`) || elsewhere.has(`${from}>${to}`), `${from} → ${to}`).toBe(true);
    }
  });
});

// ── Paths end to end ──────────────────────────────────────────────────────────

describe("approve path: journey → arrive → OTP → estimate → approve → complete", () => {
  it("moves step by step with timestamps, events, flags and the payment", async () => {
    const id = await bookingAt("assigned");

    // Start journey opens 2 h before the slot.
    await rejects(startJourney(m, id, { now: new Date(SLOT_START.getTime() - JOURNEY_LEAD_MS - 1) }), "NOT_ALLOWED");
    const startedAt = new Date(SLOT_START.getTime() - JOURNEY_LEAD_MS);
    expect(await startJourney(m, id, { now: startedAt })).toEqual({ id, status: "on_the_way" });
    expect((await booking(id)).journeyStartedAt).toEqual(startedAt);

    // ~110 m from the pin: fine, no flag.
    const arrived = await markArrived(m, id, { lat: PIN.lat + 0.001, lng: PIN.lng });
    expect(arrived.locationMismatch).toBe(false);
    expect(arrived.distanceM).toBeGreaterThan(100);
    expect(arrived.distanceM).toBeLessThan(120);
    expect((await booking(id)).arrivedAt).toBeInstanceOf(Date);
    expect((await booking(id)).flags).toEqual([]);

    // One wrong code (saved), then the right one.
    await rejects(verifyStartOtp(m, id, "0000"), "OTP_INVALID");
    expect((await otpRow(id)).attempts).toBe(1);
    expect(await verifyStartOtp(m, id, OTP)).toEqual({ id, status: "inspecting" });
    expect((await otpRow(id)).verifiedAt).toBeInstanceOf(Date);
    expect((await booking(id)).startedAt).toBeInstanceOf(Date);

    // Estimate: a rate-card item above its max, plus a custom one. The total is computed here;
    // anything the phone sends as a total is ignored.
    const above = rate.max_paise + 100;
    const sent = await submitEstimate(m, id, {
      items: [{ kind: rate.kind, name: ` ${rate.en}  `, amountPaise: above, rateKey: rate.key }, labour(30000)],
      note: "Gas leak at the joint",
      totalPaise: 1,
    } as never);
    expect(sent).toMatchObject({ status: "estimate_sent", totalPaise: above + 30000, aboveRange: true });
    const est = await estimate(sent.estimateId);
    expect(est).toMatchObject({ status: "pending", totalPaise: above + 30000, note: "Gas leak at the joint", respondedAt: null });
    expect(est.items).toEqual([
      { kind: rate.kind, name: rate.en, amount_paise: above, key: rate.key, above_range: true },
      { kind: "labour", name: "Repair work", amount_paise: 30000, key: null, above_range: false },
    ]);
    expect((await booking(id)).flags).toEqual(["estimate_out_of_range"]);

    // The customer approves from their own account.
    const approved = await respondEstimate(c, sent.estimateId, true);
    const due = fee + above + 30000;
    expect(approved).toEqual({ id, status: "in_repair", estimateId: sent.estimateId, totalDuePaise: due });
    expect(await booking(id)).toMatchObject({ approvedEstimatePaise: above + 30000, totalDuePaise: due });
    expect(await estimate(sent.estimateId)).toMatchObject({ status: "approved", respondedAt: expect.any(Date) });

    // Complete: the amount must be exactly what is due; "Customer pays online" needs Razorpay keys (P7-T02, tests/db/460).
    await rejects(completeJob(m, id, "cash", due - 1), "PAYMENT_MISMATCH");
    vi.stubEnv("RAZORPAY_KEY_ID", "");
    await rejects(completeJob(m, id, "razorpay", due), "PAYMENTS_OFF");
    vi.unstubAllEnvs();
    await rejects(completeJob(m, id, "cash", "499"), "VALIDATION");
    const before = await jobsCompleted(m.userId);
    const done = await completeJob(m, id, "cash", due);
    expect(done).toMatchObject({ id, status: "completed", method: "cash", amountPaise: due });
    expect(await booking(id)).toMatchObject({ status: "completed", paymentStatus: "paid", completedAt: expect.any(Date) });
    expect(await paymentsOf(id)).toEqual([
      expect.objectContaining({ id: done.paymentId, amountPaise: due, method: "cash", status: "captured", collectedBy: m.userId }),
    ]);
    expect(await jobsCompleted(m.userId)).toBe(before + 1);

    expect((await eventsOf(id)).map((e) => e.event)).toEqual([
      "journey_started",
      "arrived",
      "otp_failed",
      "otp_verified",
      "estimate_submitted",
      "flagged",
      "estimate_approved",
      "completed",
    ]);
    expect((await eventsOf(id)).find((e) => e.event === "flagged")?.payload).toEqual({ flag: "estimate_out_of_range", estimateId: sent.estimateId });

    // The customer's timeline doesn't show failed codes or flags.
    const seen = (await getBookingForCustomer(c, id))!.events.map((e) => e.event);
    expect(seen).not.toContain("otp_failed");
    expect(seen).not.toContain("flagged");
    expect(seen).toContain("estimate_approved");
  });
});

describe("revise and reject path", () => {
  it("a revision supersedes the old estimate; rejecting completes with the fee; the fee is recorded once", async () => {
    const id = await bookingAt("inspecting");
    const first = await submitEstimate(m, id, { items: [labour(80000)] });
    expect(first.aboveRange).toBe(false);

    expect(await reviseEstimate(m, id)).toEqual({ id, status: "inspecting" });
    expect(await estimate(first.estimateId)).toMatchObject({ status: "rejected", respondedAt: null }); // superseded
    await rejects(respondEstimate(c, first.estimateId, true), "INVALID_TRANSITION");

    const second = await submitEstimate(m, id, { items: [labour(60000)] });
    await rejects(respondEstimate(c, first.estimateId, true), "INVALID_TRANSITION"); // still the old one
    await rejects(respondEstimate(c, second.estimateId, false, "x".repeat(501)), "VALIDATION");

    const before = await jobsCompleted(m.userId);
    const rejected = await respondEstimate(c, second.estimateId, false, "  Too costly  ");
    expect(rejected).toEqual({ id, status: "completed", estimateId: second.estimateId, totalDuePaise: fee });
    expect(await booking(id)).toMatchObject({ status: "completed", totalDuePaise: fee, approvedEstimatePaise: null, paymentStatus: "unpaid", completedAt: expect.any(Date) });
    expect(await estimate(second.estimateId)).toMatchObject({ status: "rejected", respondedAt: expect.any(Date) });
    expect(await jobsCompleted(m.userId)).toBe(before + 1);
    const ev = await eventsOf(id);
    expect(ev.map((e) => e.event)).toEqual(["estimate_submitted", "estimate_revised", "estimate_submitted", "estimate_rejected"]);
    expect(ev[3]).toMatchObject({ actor: "customer", from: "estimate_sent", to: "completed", payload: { estimateId: second.estimateId, reason: "Too costly" } });

    // Only the inspection fee is collected now, once.
    await rejects(completeJob(m, id, "cash", fee), "INVALID_TRANSITION");
    await rejects(recordPayment(m, id, "cash", fee + 100), "PAYMENT_MISMATCH");
    await rejects(recordPayment(other, id, "cash", fee), "NOT_FOUND");
    const paid = await recordPayment(m, id, "cash", fee);
    expect(paid).toMatchObject({ status: "completed", amountPaise: fee, method: "cash" });
    expect((await booking(id)).paymentStatus).toBe("paid");
    await rejects(recordPayment(m, id, "cash", fee), "NOT_ALLOWED");
    expect(await paymentsOf(id)).toHaveLength(1);
  });
});

describe("start code (06 §5)", () => {
  it("locks after 5 wrong tries, even for the right code; malformed codes don't count", async () => {
    const id = await bookingAt("arrived");
    for (const bad of ["123", "12345", "12a4", "", 1234]) await rejects(verifyStartOtp(m, id, bad), "VALIDATION");
    expect((await otpRow(id)).attempts).toBe(0);

    const wrong = "9999";
    for (let i = 1; i <= 4; i++) await rejects(verifyStartOtp(m, id, wrong), "OTP_INVALID");
    await rejects(verifyStartOtp(m, id, wrong), "OTP_LOCKED"); // the 5th
    await rejects(verifyStartOtp(m, id, OTP), "OTP_LOCKED");
    expect((await otpRow(id)).attempts).toBe(5);
    expect(await booking(id)).toMatchObject({ status: "arrived", startedAt: null });
    expect((await eventsOf(id)).map((e) => e.payload)).toEqual([1, 2, 3, 4, 5].map((attempts) => ({ attempts })));
  });
});

describe("arrival distance (06 §2)", () => {
  it("more than 300 m away flags the booking once; no position records an unknown distance", async () => {
    const far = await bookingAt("on_the_way");
    const r = await markArrived(m, far, { lat: PIN.lat + 0.01, lng: PIN.lng }); // ~1.1 km
    expect(r).toMatchObject({ status: "arrived", locationMismatch: true });
    expect(r.distanceM).toBeGreaterThan(1000);
    expect((await booking(far)).flags).toEqual(["location_mismatch"]);
    const ev = await eventsOf(far);
    expect(ev.map((e) => e.event)).toEqual(["arrived", "flagged"]);
    expect(ev[1]!.payload).toEqual({ flag: "location_mismatch", distanceM: r.distanceM });

    const unknown = await bookingAt("on_the_way");
    expect(await markArrived(m, unknown)).toEqual({ id: unknown, status: "arrived", distanceM: null, locationMismatch: false });
    expect((await eventsOf(unknown))[0]!.payload).toEqual({ distanceM: null });

    const bad = await bookingAt("on_the_way");
    await rejects(markArrived(m, bad, { lat: 200, lng: 86 }), "VALIDATION");
    await rejects(markArrived(m, bad, { lat: "25.4", lng: 86 }), "VALIDATION");
    expect((await booking(bad)).status).toBe("on_the_way");
  });
});

describe("estimate rules (06 §6)", () => {
  it("rejects bad items with ESTIMATE_INVALID and leaves the booking alone", async () => {
    const id = await bookingAt("inspecting");
    const bad: unknown[] = [
      { items: [] },
      { items: [labour(5_000_001)] },
      { items: [labour(-1)] },
      { items: [labour(100.5)] },
      { items: [{ ...labour(100), name: "   " }] },
      { items: [{ ...labour(100), name: "x".repeat(81) }] },
      { items: [{ ...labour(100), kind: "tax" }] },
      { items: Array.from({ length: 21 }, () => labour(100)) },
      { items: [labour(100)], note: "x".repeat(501) },
    ];
    for (const input of bad) await rejects(submitEstimate(m, id, input as never), "ESTIMATE_INVALID");
    expect((await booking(id)).status).toBe("inspecting");
    expect(await db.select().from(estimates).where(eq(estimates.bookingId, id))).toEqual([]);
  });

  it("an amount at the rate-card max, or an unknown key, is not flagged; 20 items at ₹50,000 are fine", async () => {
    const id = await bookingAt("inspecting");
    const sent = await submitEstimate(m, id, {
      items: [
        { kind: rate.kind, name: rate.en, amountPaise: rate.max_paise, rateKey: rate.key },
        { kind: "part", name: "Something", amountPaise: 250000, rateKey: "no_such_item" },
      ],
    });
    expect(sent.aboveRange).toBe(false);
    expect((await estimate(sent.estimateId)).items.map((i) => [i.key, i.above_range])).toEqual([
      [rate.key, false],
      [null, false],
    ]);
    expect((await booking(id)).flags).toEqual([]);

    const big = await bookingAt("inspecting");
    const max = await submitEstimate(m, big, { items: Array.from({ length: 20 }, () => labour(5_000_000)) });
    expect(max.totalPaise).toBe(100_000_000);
  });
});

describe("who may act", () => {
  it("only the assigned mechanic, only the booking's customer", async () => {
    const a = await bookingAt("assigned");
    await rejects(startJourney(other, a, { now: SLOT_START }), "NOT_FOUND");
    await rejects(startJourney(c, a, { now: SLOT_START }), "FORBIDDEN");
    await rejects(startJourney(m, uuidv7(), { now: SLOT_START }), "NOT_FOUND");
    const unassigned = await bookingAt("pending", { mechanicId: null });
    await rejects(startJourney(m, unassigned, { now: SLOT_START }), "NOT_FOUND");

    await rejects(markArrived(other, await bookingAt("on_the_way")), "NOT_FOUND");
    await rejects(verifyStartOtp(other, await bookingAt("arrived"), OTP), "NOT_FOUND");
    await rejects(submitEstimate(other, await bookingAt("inspecting"), { items: [labour(100)] }), "NOT_FOUND");
    await rejects(reviseEstimate(other, await bookingAt("estimate_sent")), "NOT_FOUND");
    await rejects(completeJob(other, await bookingAt("in_repair"), "cash", fee), "NOT_FOUND");
    await rejects(completeJob(c, await bookingAt("in_repair"), "cash", fee), "FORBIDDEN");

    const sent = await bookingAt("estimate_sent");
    const e = await pendingEstimate(sent);
    await rejects(respondEstimate(m, e, true), "FORBIDDEN"); // never from the mechanic's phone
    await rejects(respondEstimate(stranger, e, true), "NOT_FOUND");
    await rejects(respondEstimate(c, uuidv7(), true), "NOT_FOUND");
    await rejects(respondEstimate(c, e, "yes"), "VALIDATION");
    expect((await booking(sent)).status).toBe("estimate_sent");
  });

  it("a suspended mechanic can't set off on a new visit", async () => {
    const suspended = await createTestMechanic("suspended", [acId]);
    created.push(suspended.userId);
    const id = await bookingAt("assigned", { mechanicId: suspended.userId });
    await rejects(startJourney(suspended, id, { now: SLOT_START }), "MECHANIC_NOT_APPROVED");
    expect((await booking(id)).status).toBe("assigned");
  });
});

describe("races (row lock)", () => {
  it("approve vs reject at once: exactly one wins", async () => {
    const id = await bookingAt("estimate_sent");
    const e = await pendingEstimate(id);
    const results = await Promise.allSettled([respondEstimate(c, e, true), respondEstimate(c, e, false)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect((failed.reason as AppError).code).toBe("INVALID_TRANSITION");
    expect((await eventsOf(id)).filter((ev) => ev.event.startsWith("estimate_"))).toHaveLength(1);
  });

  it("a double tap on Complete records one payment", async () => {
    const id = await bookingAt("in_repair");
    const results = await Promise.allSettled([completeJob(m, id, "cash", fee), completeJob(m, id, "cash", fee)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await paymentsOf(id)).toHaveLength(1);
  });

  it("two estimates sent at once: one pending estimate", async () => {
    const id = await bookingAt("inspecting");
    const results = await Promise.allSettled([submitEstimate(m, id, { items: [labour(100)] }), submitEstimate(m, id, { items: [labour(200)] })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.select().from(estimates).where(eq(estimates.bookingId, id))).toHaveLength(1);
  });
});
