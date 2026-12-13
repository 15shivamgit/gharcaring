import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { adminAuditLog, bookingOtps, bookings, invoices, payments, refunds } from "@/lib/db/schema";
import type { BookingStatus, PaymentMethod, PaymentTxnStatus } from "@/lib/db/schema/enums";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { financeCounts, invoicesForGstExport, listInvoicesForAdmin, listPaymentFollowUps, listPaymentsForAdmin } from "@/lib/data/admin-payments";
import { exportGstMonth, exportPayments } from "@/lib/export/payments";
import { parsePaymentFilters } from "@/lib/payments/admin-filters";
import { maskPhone } from "@/lib/auth/phone";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// AC-T15 (09 §6.5): finance finds any payment by booking code or Razorpay id, follows up failed
// payments, finds invoices and exports the GST month — only in the staff's cities.

const db = requireDb();
const created: string[] = [];
const NOW = new Date();
const TODAY = todayIST(NOW);
const RUN = Date.now().toString(36).toUpperCase();
let n = 0;
const uniq = () => `${RUN}${String(++n).padStart(3, "0")}`;

let acId: string;
let customer: Actor & { phone: string };
let finance: Actor;
let opsManager: Actor;
let patnaFinance: Actor;
let editor: Actor;

async function booking({ city = "Begusarai", status = "completed", paymentStatus = "paid", fee = 0 }: { city?: string; status?: BookingStatus; paymentStatus?: "paid" | "unpaid"; fee?: number } = {}) {
  const id = uuidv7();
  const code = `T${uniq()}`;
  await db.insert(bookings).values({
    id,
    code,
    customerId: customer.userId,
    categoryId: acId,
    status,
    addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city, pincode: "851134" },
    scheduledDate: addDays(TODAY, -1),
    timeSlot: "09_12",
    issueTags: [],
    inspectionFeePaise: 19_900,
    totalDuePaise: 19_900,
    paymentStatus,
    cancellationFeePaise: fee,
    createdBy: finance.userId,
    flags: [],
  });
  await db.insert(bookingOtps).values({ bookingId: id, otp: "4826" });
  return { id, code };
}

async function payment(
  bookingId: string,
  { method = "razorpay", status = "captured", amount = 19_900, refunded = 0, minutesAgo = 60 }: { method?: PaymentMethod; status?: PaymentTxnStatus; amount?: number; refunded?: number; minutesAgo?: number } = {},
) {
  const id = uuidv7();
  const at = new Date(NOW.getTime() - minutesAgo * 60_000);
  const online = method === "razorpay";
  const rzp = { order: `order_T${uniq()}`, pay: `pay_T${uniq()}` };
  await db.insert(payments).values({
    id,
    bookingId,
    amountPaise: amount,
    method,
    status,
    paidTo: online ? "company" : "mechanic",
    razorpayOrderId: online ? rzp.order : null,
    razorpayPaymentId: online && status !== "created" ? rzp.pay : null,
    refundedPaise: refunded,
    capturedAt: status === "captured" || status === "refunded" ? at : null,
    createdAt: at,
  });
  return { id, ...rzp };
}

async function invoice(bookingId: string, paymentId: string, issuedAt: Date, amount = 19_900) {
  const number = `GC/INV/T/${uniq()}`;
  await db.insert(invoices).values({
    id: uuidv7(),
    bookingId,
    paymentId,
    number,
    financialYear: "9999-00",
    seq: ++n,
    amountPaise: amount,
    issuedAt,
    details: {
      seller: { name: "GharCare", address: "Patna", gstin: "", phone: "" },
      bookingCode: "x",
      service: { en: "AC repair", hi: "एसी रिपेयर" },
      completedAt: null,
      lines: [
        { kind: "inspection", label: null, text: null, amount_paise: 4_900 },
        { kind: "part", label: null, text: "Capacitor", amount_paise: amount - 4_900 },
      ],
      payment: { method: "razorpay", paidTo: "company", paidAt: issuedAt.toISOString() },
      warrantyDays: 30,
    },
  });
  return number;
}

const find = (actor: Actor, q: string) => listPaymentsForAdmin(actor, parsePaymentFilters({ q }, NOW));

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  customer = await createTestUser("customer");
  finance = await createTestStaff("finance", ["Begusarai"]);
  opsManager = await createTestStaff("ops_manager");
  patnaFinance = await createTestStaff("finance", ["Patna"]);
  editor = await createTestStaff("content_editor");
  created.push(customer.userId, finance.userId, opsManager.userId, patnaFinance.userId, editor.userId);
});

afterAll(async () => {
  await db.delete(adminAuditLog).where(eq(adminAuditLog.adminId, finance.userId));
  await deleteTestUsers(created);
  await closeDb();
});

describe("finding a payment", () => {
  it("by booking code (whole, part, any case), Razorpay payment / order / refund id or invoice number — whatever its date", async () => {
    const b = await booking();
    const old = 100 * 24 * 60; // 100 days ago: outside the default 30 days
    const p = await payment(b.id, { minutesAgo: old, refunded: 5_000 });
    const rfnd = `rfnd_T${uniq()}`;
    await db.insert(refunds).values({ id: uuidv7(), paymentId: p.id, bookingId: b.id, amountPaise: 5_000, status: "processed", razorpayRefundId: rfnd, createdBy: finance.userId });
    const number = await invoice(b.id, p.id, new Date(NOW.getTime() - old * 60_000));

    for (const q of [b.code, b.code.toLowerCase(), b.code.slice(-6), p.pay, p.order, rfnd, number, number.toLowerCase()]) {
      const { rows } = await find(finance, q);
      expect(rows.map((r) => r.id), q).toEqual([p.id]);
    }
    const [row] = (await find(finance, p.pay)).rows;
    expect(row).toMatchObject({ bookingId: b.id, bookingCode: b.code, city: "Begusarai", method: "razorpay", paidTo: "company", status: "captured", amountPaise: 19_900, refundedPaise: 5_000, razorpayOrderId: p.order, razorpayPaymentId: p.pay, invoiceNumber: number, canRefund: true });

    // Not in the default 30 days without a search; nothing for text that can't be an id or code.
    expect((await listPaymentsForAdmin(finance, parsePaymentFilters({}, NOW))).rows.map((r) => r.id)).not.toContain(p.id);
    expect((await find(finance, "pay_ %")).rows).toEqual([]);
    expect((await find(finance, "pay_Nothing123")).totals).toEqual({ count: 0, receivedPaise: 0, refundedPaise: 0 });
  });

  it("only in the staff's cities; refund only with payment.refund on a received online payment not fully refunded", async () => {
    const patna = await booking({ city: "Patna" });
    const pp = await payment(patna.id);
    expect((await find(finance, patna.code)).rows).toEqual([]);
    expect((await find(patnaFinance, patna.code)).rows.map((r) => r.id)).toEqual([pp.id]);

    const b = await booking();
    const full = await payment(b.id, { status: "refunded", refunded: 19_900 });
    const cash = await payment(b.id, { method: "cash", minutesAgo: 30 });
    const fresh = await payment(b.id, { minutesAgo: 10 });
    const rows = (await find(finance, b.code)).rows;
    // Newest first.
    expect(rows.map((r) => [r.id, r.canRefund])).toEqual([
      [fresh.id, true],
      [cash.id, false],
      [full.id, false],
    ]);
    // The ops manager sees payments but may not refund.
    expect((await find(opsManager, b.code)).rows.every((r) => !r.canRefund)).toBe(true);
  });

  it("filters by method, status and dates; totals count received and refunded money", async () => {
    const b = await booking();
    await payment(b.id, { status: "failed", minutesAgo: 5 });
    const ok = await payment(b.id, { status: "captured", minutesAgo: 4, refunded: 1_000 });
    await payment(b.id, { method: "cash", status: "captured", minutesAgo: 3, amount: 10_000 });
    const all = await listPaymentsForAdmin(finance, parsePaymentFilters({ q: b.code }, NOW));
    expect(all.totals).toEqual({ count: 3, receivedPaise: 29_900, refundedPaise: 1_000 });
    const online = await listPaymentsForAdmin(finance, parsePaymentFilters({ q: b.code, method: "razorpay", status: "captured" }, NOW));
    expect(online.rows.map((r) => r.id)).toEqual([ok.id]);
    // Dates: the payment's own IST day has it; the days before don't (its day, not "today": a run near midnight).
    const day = todayIST(new Date(NOW.getTime() - 4 * 60_000));
    const onDay = (await listPaymentsForAdmin(finance, parsePaymentFilters({ from: day, to: day }, NOW))).rows.map((r) => r.id);
    expect(onDay).toContain(ok.id);
    const before = (await listPaymentsForAdmin(finance, parsePaymentFilters({ from: addDays(day, -3), to: addDays(day, -1) }, NOW))).rows.map((r) => r.id);
    expect(before).not.toContain(ok.id);
  });

  it("without payment.view: refused", async () => {
    await expect(find(editor, "x")).rejects.toBeInstanceOf(AppError);
    await expect(listPaymentFollowUps(editor)).rejects.toThrow("FORBIDDEN");
    await expect(listInvoicesForAdmin(editor, { month: "2026-12" })).rejects.toThrow("FORBIDDEN");
  });
});

describe("failed-payment follow-up", () => {
  it("unpaid bookings with a failed or dropped online payment, one row per booking; paid, fresh and fee-less cancelled ones are not", async () => {
    const failed = await booking({ paymentStatus: "unpaid" });
    await payment(failed.id, { status: "failed", minutesAgo: 90 });
    await payment(failed.id, { status: "created", minutesAgo: 45, amount: 21_000 });
    const fresh = await booking({ paymentStatus: "unpaid" });
    await payment(fresh.id, { status: "created", minutesAgo: 5 });
    const paid = await booking();
    await payment(paid.id, { status: "failed", minutesAgo: 90 });
    const cancelledNoFee = await booking({ status: "cancelled", paymentStatus: "unpaid" });
    await payment(cancelledNoFee.id, { status: "failed", minutesAgo: 90 });
    const cancelledFee = await booking({ status: "cancelled", paymentStatus: "unpaid", fee: 4_900 });
    await payment(cancelledFee.id, { status: "failed", minutesAgo: 20, amount: 4_900 });
    const cash = await booking({ paymentStatus: "unpaid" });
    await payment(cash.id, { method: "cash", status: "failed", minutesAgo: 90 });
    const patna = await booking({ city: "Patna", paymentStatus: "unpaid" });
    await payment(patna.id, { status: "failed", minutesAgo: 90 });

    const rows = (await listPaymentFollowUps(finance, { now: NOW })).filter((r) => r.bookingCode.startsWith(`T${RUN}`));
    expect(rows.map((r) => r.bookingId)).toEqual([cancelledFee.id, failed.id]);
    // Finance sees full phones: the number to call.
    expect(rows[1]).toMatchObject({ bookingCode: failed.code, city: "Begusarai", amountPaise: 21_000, attempts: 2, lastStatus: "created", fullPhone: true, phone: customer.phone });
    // A role that sees phones masked (none has payment.view today) would get them masked.
    const masked: Actor = { ...finance, staff: { ...finance.staff!, role: "ops_agent" } };
    const row = (await listPaymentFollowUps(masked, { now: NOW })).find((r) => r.bookingId === failed.id);
    expect(row).toMatchObject({ phone: maskPhone(customer.phone), fullPhone: false });

    const counts = await financeCounts(finance, { now: NOW });
    expect(counts.followUps).toBeGreaterThanOrEqual(2);
    expect(counts.refundsPending).toBeGreaterThanOrEqual(0);
  });

  it("the dashboard count includes refunds on their way in the staff's cities", async () => {
    const b = await booking();
    const p = await payment(b.id);
    const before = (await financeCounts(finance, { now: NOW })).refundsPending;
    await db.insert(refunds).values({ id: uuidv7(), paymentId: p.id, bookingId: b.id, amountPaise: 1_000, status: "pending", createdBy: finance.userId });
    expect((await financeCounts(finance, { now: NOW })).refundsPending).toBe(before + 1);
  });
});

describe("invoices and the GST month", () => {
  it("a month's invoices newest first; search by number or booking code in any month; GST rows by number", async () => {
    const month = TODAY.slice(0, 7);
    const a = await booking();
    const pa = await payment(a.id);
    const na = await invoice(a.id, pa.id, new Date(NOW.getTime() - 60_000), 29_900);
    const b = await booking();
    const pb = await payment(b.id);
    const nb = await invoice(b.id, pb.id, NOW);
    const patna = await booking({ city: "Patna" });
    const pp = await payment(patna.id);
    const np = await invoice(patna.id, pp.id, NOW);

    const list = (await listInvoicesForAdmin(finance, { month })).rows.map((r) => r.number);
    expect(list.indexOf(nb)).toBeLessThan(list.indexOf(na));
    expect(list).not.toContain(np);
    expect((await listInvoicesForAdmin(finance, { month: "2001-01", q: na.toLowerCase() })).rows.map((r) => r.bookingCode)).toEqual([a.code]);
    expect((await listInvoicesForAdmin(finance, { month: "2001-01", q: b.code })).rows.map((r) => r.number)).toEqual([nb]);
    expect((await listInvoicesForAdmin(finance, { month: "2001-01", q: "a b" })).rows).toEqual([]);

    const gst = (await invoicesForGstExport(finance, month, 10_000)).filter((r) => r.number.startsWith("GC/INV/T/"));
    expect(gst.map((r) => r.number)).toEqual([na, nb]);
    expect(gst[0]).toMatchObject({ bookingCode: a.code, amountPaise: 29_900, refundedPaise: 0 });

    const out = await exportGstMonth(finance, month);
    expect(out.csv).toContain(`${na},`);
    expect(out.csv).not.toContain(np);
    const [audit] = await db
      .select()
      .from(adminAuditLog)
      .where(and(eq(adminAuditLog.adminId, finance.userId), eq(adminAuditLog.action, "invoice.export")));
    expect(audit?.payload).toMatchObject({ month });
  });

  it("the payments CSV is audited with the filters", async () => {
    const b = await booking();
    await payment(b.id);
    const out = await exportPayments(finance, parsePaymentFilters({ q: b.code }, NOW));
    expect(out.rows).toBe(1);
    expect(out.csv).toContain(b.code);
    const [audit] = await db
      .select()
      .from(adminAuditLog)
      .where(and(eq(adminAuditLog.adminId, finance.userId), eq(adminAuditLog.action, "payment.export")));
    expect(audit?.payload).toMatchObject({ q: b.code, rows: 1 });
  });
});
