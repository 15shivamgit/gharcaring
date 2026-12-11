import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { and, asc, eq, sql } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { appSettings, bookingOtps, bookings, mechanicLedger, mechanics } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getLedgerBalancesForAdmin, getMyEarnings, getMyLedger } from "@/lib/data/ledger";
import { completeJob, recordPayment } from "@/lib/services/jobs";
import { commissionOf } from "@/lib/services/ledger";
import { confirmOnlinePayment, startOnlinePayment } from "@/lib/services/online-payments";
import type { Order, PaymentsProvider, PaymentsResult } from "@/lib/payments/provider";
import { hmacSha256Hex, verifyPaymentSignature, type CheckoutResult } from "@/lib/payments/signature";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// P7-T04 (03 §mechanic_ledger, 06 §8): the partner ledger. Cash / UPI to the technician → they owe
// the commission; online / UPI to GharCare → GharCare owes the earning; in-house → nothing.

const db = requireDb();
const created: string[] = [];
const DAY = addDays(todayIST(), 1);
const SECRET = "e2eKeySecret0123456789";
const KEY_ID = "rzp_test_DbTest123456";
const UPI = "gharcare@okaxis";

let acId: string;
let fee: number;
let c: Actor & { phone: string };
let savedCommission: unknown;
let savedUpi: unknown;
let seq = 0;

const provider: PaymentsProvider = {
  name: "razorpay",
  mode: "test",
  keyId: KEY_ID,
  webhooksOn: false,
  createOrder: async ({ amountPaise }): Promise<PaymentsResult<Order>> => ({
    ok: true,
    value: { orderId: `order_Lg${String(++seq).padStart(10, "0")}`, amountPaise, currency: "INR" },
  }),
  verifyPayment: (input) => verifyPaymentSignature(input, SECRET),
  verifyWebhook: () => false,
  refund: async () => ({ ok: false, error: "unused" }),
};

const signed = (orderId: string): CheckoutResult => {
  const paymentId = `pay_Lg${String(++seq).padStart(10, "0")}`;
  return { orderId, paymentId, signature: hmacSha256Hex(SECRET, `${orderId}|${paymentId}`) };
};

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function setting(key: string, value: unknown) {
  if (value === undefined) await db.delete(appSettings).where(eq(appSettings.key, key));
  else await db.insert(appSettings).values({ key, value }).onDuplicateKeyUpdate({ set: { value } });
}

async function partner(city: string | null = null) {
  const m = await createTestMechanic("approved", [acId]);
  created.push(m.userId);
  if (city) await db.update(mechanics).set({ baseCity: city }).where(eq(mechanics.id, m.userId));
  return m;
}

/** A booking of `m` in `status`, owing `totalDuePaise` (inspection fee + an approved estimate). */
async function bookingAt(m: Actor, status: BookingStatus, totalDuePaise: number) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `L${id.replace(/-/g, "").slice(-12)}`,
    customerId: c.userId,
    mechanicId: m.userId,
    categoryId: acId,
    status,
    addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city: "Begusarai", pincode: "851134" },
    scheduledDate: DAY,
    timeSlot: "09_12",
    issueTags: ["Not cooling"],
    inspectionFeePaise: Math.min(fee, totalDuePaise),
    approvedEstimatePaise: totalDuePaise > fee ? totalDuePaise - fee : null,
    totalDuePaise,
    completedAt: status === "completed" ? new Date() : null,
    createdBy: c.userId,
    flags: [],
  });
  await db.insert(bookingOtps).values({ bookingId: id, otp: "4826" });
  return id;
}

const entriesOf = async (bookingId: string) =>
  (await db.select().from(mechanicLedger).where(eq(mechanicLedger.bookingId, bookingId)).orderBy(asc(mechanicLedger.entryType))).map((e) => [
    e.entryType,
    e.amountPaise,
  ]);
const sumOf = async (mechanicId: string) =>
  Number((await db.select({ s: sql<string>`COALESCE(SUM(${mechanicLedger.amountPaise}), 0)` }).from(mechanicLedger).where(eq(mechanicLedger.mechanicId, mechanicId)))[0]!.s);

/** "Customer pays online", then the customer's signed Checkout result. */
async function paidOnline(m: Actor, total: number, now = new Date()) {
  const id = await bookingAt(m, "in_repair", total);
  await completeJob(m, id, "razorpay", total, undefined, { now });
  const { orderId } = await startOnlinePayment(c, id, { provider, now });
  const result = signed(orderId);
  expect(await confirmOnlinePayment(c, id, result, { provider, now })).toEqual({ paid: true, repeat: false });
  return { id, result };
}

beforeAll(async () => {
  await seedCatalog(db);
  const ac = (await getActiveCategoryBySlug("ac-repair"))!;
  acId = ac.id;
  fee = ac.inspectionFeePaise;
  c = await createTestUser("customer");
  created.push(c.userId);
  savedCommission = (await db.select().from(appSettings).where(eq(appSettings.key, "commission_percent")))[0]?.value;
  savedUpi = (await db.select().from(appSettings).where(eq(appSettings.key, "company_upi_id")))[0]?.value;
  await setting("commission_percent", 20);
  await setting("company_upi_id", UPI);
  vi.stubEnv("RAZORPAY_KEY_ID", KEY_ID);
  vi.stubEnv("RAZORPAY_KEY_SECRET", SECRET);
});

afterEach(async () => setting("commission_percent", 20));

afterAll(async () => {
  vi.unstubAllEnvs();
  await setting("commission_percent", savedCommission);
  await setting("company_upi_id", savedUpi);
  await deleteTestUsers(created);
  await closeDb();
});

describe("commissionOf", () => {
  it("rounds to the nearest paisa", () => {
    expect(commissionOf(100_000, 20)).toBe(20_000);
    expect(commissionOf(99_900, 12.5)).toBe(12_488); // 12 487.5 → 12 488
    expect(commissionOf(99_901, 0)).toBe(0);
    expect(commissionOf(333, 100)).toBe(333);
  });
});

describe("job entries", () => {
  it("cash: earning, commission and the cash taken back → the technician owes the commission", async () => {
    const m = await partner();
    const id = await bookingAt(m, "in_repair", 100_000);
    await completeJob(m, id, "cash", 100_000);
    expect(await entriesOf(id)).toEqual([
      ["job_earning", 100_000],
      ["commission", -20_000],
      ["collected", -100_000],
    ]);
    const [commission] = await db.select().from(mechanicLedger).where(and(eq(mechanicLedger.entryType, "commission"), eq(mechanicLedger.bookingId, id)));
    expect(commission).toMatchObject({ note: "20%", mechanicId: m.userId });
    expect(await sumOf(m.userId)).toBe(-20_000);
  });

  it("UPI to the technician's own account counts like cash; UPI to GharCare like online", async () => {
    const m = await partner();
    const own = await bookingAt(m, "in_repair", 50_000);
    await completeJob(m, own, "upi_direct", 50_000, "mechanic");
    expect(await entriesOf(own)).toEqual([
      ["job_earning", 50_000],
      ["commission", -10_000],
      ["collected", -50_000],
    ]);
    const toUs = await bookingAt(m, "in_repair", 30_000);
    await completeJob(m, toUs, "upi_direct", 30_000, "company");
    expect(await entriesOf(toUs)).toEqual([
      ["job_earning", 30_000],
      ["commission", -6_000],
    ]);
    expect(await sumOf(m.userId)).toBe(-10_000 + 24_000);
  });

  it("online: nothing at completion; earning + commission once the payment is captured, once", async () => {
    const m = await partner();
    const id = await bookingAt(m, "in_repair", 200_000);
    await completeJob(m, id, "razorpay", 200_000);
    expect(await entriesOf(id)).toEqual([]);
    const { orderId } = await startOnlinePayment(c, id, { provider });
    const result = signed(orderId);
    await confirmOnlinePayment(c, id, result, { provider });
    expect(await entriesOf(id)).toEqual([
      ["job_earning", 200_000],
      ["commission", -40_000],
    ]);
    // The same answer again (a retry, or the webhook's twin): no second posting.
    expect(await confirmOnlinePayment(c, id, result, { provider })).toEqual({ paid: true, repeat: true });
    expect(await sumOf(m.userId)).toBe(160_000);
  });

  it("recordPayment after a rejected estimate posts the inspection fee", async () => {
    const m = await partner();
    const id = await bookingAt(m, "completed", fee);
    await recordPayment(m, id, "cash", fee);
    expect(await entriesOf(id)).toEqual([
      ["job_earning", fee],
      ["commission", -commissionOf(fee, 20)],
      ["collected", -fee],
    ]);
  });

  it("an online payment after cash is a double payment: the ledger keeps only the cash", async () => {
    const m = await partner();
    const id = await bookingAt(m, "in_repair", 80_000);
    await completeJob(m, id, "razorpay", 80_000);
    const { orderId } = await startOnlinePayment(c, id, { provider });
    await recordPayment(m, id, "cash", 80_000);
    expect(await confirmOnlinePayment(c, id, signed(orderId), { provider })).toEqual({ paid: false, repeat: false });
    expect((await db.select().from(bookings).where(eq(bookings.id, id)))[0]!.flags).toContain("double_payment");
    expect(await entriesOf(id)).toEqual([
      ["job_earning", 80_000],
      ["commission", -16_000],
      ["collected", -80_000],
    ]);
  });

  it("uses the commission setting of the moment, and skips a 0 commission or a 0 total", async () => {
    const m = await partner();
    await setting("commission_percent", 12.5);
    const a = await bookingAt(m, "in_repair", 99_900);
    await completeJob(m, a, "upi_direct", 99_900, "company");
    expect(await entriesOf(a)).toEqual([
      ["job_earning", 99_900],
      ["commission", -12_488],
    ]);
    expect((await db.select().from(mechanicLedger).where(and(eq(mechanicLedger.bookingId, a), eq(mechanicLedger.entryType, "commission"))))[0]!.note).toBe("12.5%");

    await setting("commission_percent", 0);
    const b = await bookingAt(m, "in_repair", 40_000);
    await completeJob(m, b, "cash", 40_000);
    expect(await entriesOf(b)).toEqual([
      ["job_earning", 40_000],
      ["collected", -40_000],
    ]);

    const free = await bookingAt(m, "in_repair", 0);
    await completeJob(m, free, "cash", 0);
    expect(await entriesOf(free)).toEqual([]);
  });

  it("an in-house technician's jobs write no ledger entry (ADR-028)", async () => {
    const m = await partner();
    await db.update(mechanics).set({ employmentType: "in_house" }).where(eq(mechanics.id, m.userId));
    const cash = await bookingAt(m, "in_repair", 60_000);
    await completeJob(m, cash, "cash", 60_000);
    const toUs = await bookingAt(m, "in_repair", 60_000);
    await completeJob(m, toUs, "upi_direct", 60_000, "company");
    const online = await paidOnline(m, 60_000);
    for (const id of [cash, toUs, online.id]) expect(await entriesOf(id)).toEqual([]);
    expect(await sumOf(m.userId)).toBe(0);
    await rejects(getMyLedger(m), "NOT_ALLOWED");
  });
});

describe("getMyEarnings (P7-T05)", () => {
  // Thursday 10 Dec 2026, 18:00 IST: the week began Monday 7 Dec, the chart covers 4–10 Dec.
  const NOW = new Date("2026-12-10T12:30:00Z");
  const at = (date: string, time = "12:00") => new Date(`${date}T${time}:00+05:30`);

  it("balance, today / week / month, the 7-day bars, the period's jobs, unpaid jobs and payouts", async () => {
    const m = await partner();
    const cash = await bookingAt(m, "in_repair", 100_000);
    await completeJob(m, cash, "cash", 100_000, undefined, { now: at("2026-12-10", "09:00") });
    const online = await paidOnline(m, 250_000, at("2026-12-08"));
    const own = await bookingAt(m, "in_repair", 45_000);
    await completeJob(m, own, "upi_direct", 45_000, "mechanic", { now: at("2026-12-02") });
    const old = await bookingAt(m, "in_repair", 15_000); // last month: balance only
    await completeJob(m, old, "upi_direct", 15_000, "company", { now: at("2026-11-29") });
    const waiting = await bookingAt(m, "in_repair", 30_000); // "Customer pays online", not paid yet
    await completeJob(m, waiting, "razorpay", 30_000, undefined, { now: at("2026-12-10", "10:00") });
    await db.insert(mechanicLedger).values({ id: uuidv7(), mechanicId: m.userId, entryType: "payout", amountPaise: -50_000, note: "UTR 4417", createdAt: at("2026-12-09") });

    const week = await getMyEarnings(m, { period: "week", now: NOW });
    expect(week.balancePaise).toBe(-20_000 + 200_000 - 9_000 + 12_000 - 50_000);
    expect(week.balancePaise).toBe((await getMyLedger(m)).balancePaise);
    expect(week.totals).toEqual({
      today: { jobs: 1, amountPaise: 100_000, commissionPaise: 20_000, sharePaise: 80_000, keptPaise: 100_000, companyPaise: 0 },
      week: { jobs: 2, amountPaise: 350_000, commissionPaise: 70_000, sharePaise: 280_000, keptPaise: 100_000, companyPaise: 250_000 },
      month: { jobs: 3, amountPaise: 395_000, commissionPaise: 79_000, sharePaise: 316_000, keptPaise: 145_000, companyPaise: 250_000 },
    });
    expect(week.jobs.map((j) => [j.bookingId, j.method, j.paidTo, j.amountPaise, j.commissionPaise, j.sharePaise])).toEqual([
      [cash, "cash", "mechanic", 100_000, 20_000, 80_000],
      [online.id, "razorpay", "company", 250_000, 50_000, 200_000],
    ]);
    expect(week.jobs[0]).toMatchObject({ category: { nameEn: "AC Repair" }, paidAt: at("2026-12-10", "09:00") });
    expect(week.days.map((d) => [d.date, d.sharePaise])).toEqual([
      ["2026-12-04", 0],
      ["2026-12-05", 0],
      ["2026-12-06", 0],
      ["2026-12-07", 0],
      ["2026-12-08", 200_000],
      ["2026-12-09", 0],
      ["2026-12-10", 80_000],
    ]);
    expect(week.unpaid).toEqual({ jobs: 1, amountPaise: 30_000 });
    expect(week.settlements.map((s) => [s.entryType, s.amountPaise, s.note])).toEqual([["payout", -50_000, "UTR 4417"]]);

    expect((await getMyEarnings(m, { period: "today", now: NOW })).jobs.map((j) => j.bookingId)).toEqual([cash]);
    expect((await getMyEarnings(m, { period: "month", now: NOW })).jobs.map((j) => j.bookingId)).toEqual([cash, online.id, own]);
  });

  it("a partner with nothing yet; only partners", async () => {
    const m = await partner();
    expect(await getMyEarnings(m, { period: "today", now: NOW })).toMatchObject({
      balancePaise: 0,
      jobs: [],
      unpaid: { jobs: 0, amountPaise: 0 },
      settlements: [],
      totals: { month: { jobs: 0, sharePaise: 0 } },
    });
    await rejects(getMyEarnings(c, { period: "today" }), "FORBIDDEN");
    await db.update(mechanics).set({ employmentType: "in_house" }).where(eq(mechanics.id, m.userId));
    await rejects(getMyEarnings(m, { period: "today" }), "NOT_ALLOWED");
  });
});

describe("balances", () => {
  it("mixed cash / online data: the balance, the entries and a cut-off", async () => {
    const m = await partner();
    const t0 = new Date(Date.now() - 3 * 86_400_000);
    const t1 = new Date(t0.getTime() + 86_400_000);
    const t2 = new Date(t1.getTime() + 86_400_000);

    const cash = await bookingAt(m, "in_repair", 100_000); // − 20 000
    await completeJob(m, cash, "cash", 100_000, undefined, { now: t0 });
    await paidOnline(m, 250_000, t1); // + 200 000
    const own = await bookingAt(m, "in_repair", 45_000); // − 9 000
    await completeJob(m, own, "upi_direct", 45_000, "mechanic", { now: t2 });
    const toUs = await bookingAt(m, "in_repair", 15_000); // + 12 000
    await completeJob(m, toUs, "upi_direct", 15_000, "company", { now: t2 });
    const expected = -20_000 + 200_000 - 9_000 + 12_000;

    expect(await sumOf(m.userId)).toBe(expected);
    const mine = await getMyLedger(m);
    expect(mine.balancePaise).toBe(expected);
    expect(mine.entries).toHaveLength(3 + 2 + 3 + 2);
    expect(mine.entries[mine.entries.length - 1]!.createdAt.getTime()).toBe(t0.getTime()); // newest first
    const code = (await db.select({ code: bookings.code }).from(bookings).where(eq(bookings.id, cash)))[0]!.code;
    expect(mine.entries.filter((e) => e.bookingId === cash).map((e) => e.bookingCode)).toEqual([code, code, code]);
    expect((await getMyLedger(m, { limit: 2 })).entries).toHaveLength(2);

    // Before t2: the cash job and the online job only.
    expect((await getMyLedger(m, { until: t2 })).balancePaise).toBe(-20_000 + 200_000);
    expect((await getMyLedger(m, { until: t0 })).balancePaise).toBe(0);
  });

  it("getMyLedger is the partner's own; the admin list needs payout.manage and keeps to the staff's cities", async () => {
    const patna = await partner("Patna");
    const bgs = await partner("Begusarai");
    for (const m of [patna, bgs]) {
      const id = await bookingAt(m, "in_repair", 10_000);
      await completeJob(m, id, "upi_direct", 10_000, "company");
    }
    await rejects(getMyLedger(c), "FORBIDDEN");
    expect(await getMyLedger(bgs)).toMatchObject({ balancePaise: 8_000 });

    const owner = await createTestUser("admin");
    const finance = await createTestStaff("finance", ["Patna"]);
    const agent = await createTestStaff("ops_agent");
    created.push(owner.userId, finance.userId, agent.userId);
    await rejects(getLedgerBalancesForAdmin(agent), "FORBIDDEN");
    await rejects(getLedgerBalancesForAdmin(c), "FORBIDDEN");

    const all = new Map((await getLedgerBalancesForAdmin(owner)).map((r) => [r.mechanicId, r.balancePaise]));
    expect(all.get(patna.userId)).toBe(8_000);
    expect(all.get(bgs.userId)).toBe(8_000);
    const scoped = new Map((await getLedgerBalancesForAdmin(finance)).map((r) => [r.mechanicId, r.balancePaise]));
    expect(scoped.get(patna.userId)).toBe(8_000);
    expect(scoped.has(bgs.userId)).toBe(false);
    expect((await getLedgerBalancesForAdmin(owner, { until: new Date(0) })).find((r) => r.mechanicId === patna.userId)).toBeUndefined();
  });

  it("a payment is posted once (unique payment + entry type)", async () => {
    const m = await partner();
    const id = await bookingAt(m, "in_repair", 10_000);
    const done = await completeJob(m, id, "cash", 10_000);
    await expect(
      db.insert(mechanicLedger).values({ id: uuidv7(), mechanicId: m.userId, bookingId: id, paymentId: done.paymentId, entryType: "job_earning", amountPaise: 10_000, createdAt: new Date() }),
    ).rejects.toThrow();
  });
});
