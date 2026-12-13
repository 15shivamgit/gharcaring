import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { appSettings, bookingOtps, bookings, invoiceCounters, invoices, payments } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getBookingForAdmin, getBookingForCustomer } from "@/lib/data/bookings";
import { getInvoiceAccess } from "@/lib/data/invoices";
import { completeJob, recordPayment, respondEstimate, submitEstimate } from "@/lib/services/jobs";
import { ensureInvoice } from "@/lib/services/invoices";
import { confirmOnlinePayment, startOnlinePayment } from "@/lib/services/online-payments";
import { financialYearOf, INVOICE_NUMBER } from "@/lib/invoices/details";
import type { Order, PaymentsProvider, PaymentsResult } from "@/lib/payments/provider";
import { hmacSha256Hex, verifyPaymentSignature } from "@/lib/payments/signature";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// P7-T07 (03 §invoices, FR-C-20): one invoice per paid booking, issued in the paying transaction,
// numbered GC/INV/<FY>/<seq> without gaps; frozen details; who may read it.

const db = requireDb();
const created: string[] = [];
const DAY = addDays(todayIST(), 1);
const SECRET = "e2eKeySecret0123456789";
const KEY_ID = "rzp_test_DbTest123456";
const FAR_YEARS = ["2098-99", "2099-00"];
const SETTING_KEYS = ["business_name", "business_address", "business_gstin", "support_phone", "warranty_days"];

let acId: string;
let fee: number;
let c: Actor & { phone: string };
let other: Actor & { phone: string };
let m: Actor;
let saved: { key: string; value: unknown }[] = [];
let seq = 0;

const provider: PaymentsProvider = {
  name: "razorpay",
  mode: "test",
  keyId: KEY_ID,
  webhooksOn: false,
  createOrder: async ({ amountPaise }): Promise<PaymentsResult<Order>> => ({
    ok: true,
    value: { orderId: `order_Iv${String(++seq).padStart(10, "0")}`, amountPaise, currency: "INR" },
  }),
  verifyPayment: (input) => verifyPaymentSignature(input, SECRET),
  verifyWebhook: () => false,
  refund: async () => ({ ok: false, error: "unused" }),
};

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function setting(key: string, value: unknown) {
  if (value === undefined) await db.delete(appSettings).where(eq(appSettings.key, key));
  else await db.insert(appSettings).values({ key, value }).onDuplicateKeyUpdate({ set: { value } });
}

async function bookingAt(status: BookingStatus, extra: Partial<typeof bookings.$inferInsert> = {}) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `I${id.replace(/-/g, "").slice(-12)}`,
    customerId: c.userId,
    mechanicId: m.userId,
    categoryId: acId,
    status,
    addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city: "Begusarai", pincode: "851134" },
    scheduledDate: DAY,
    timeSlot: "09_12",
    issueTags: ["Not cooling"],
    inspectionFeePaise: fee,
    totalDuePaise: fee,
    createdBy: c.userId,
    flags: [],
    ...extra,
  });
  await db.insert(bookingOtps).values({ bookingId: id, otp: "4826" });
  return id;
}

/** Inspecting → estimate (a rate-card part + a custom labour line) → approved → in_repair. Returns the total due. */
async function approvedRepair(bookingId: string, now?: Date) {
  const est = await submitEstimate(
    m,
    bookingId,
    {
      items: [
        { kind: "part", name: "Gas refill", amountPaise: 200_000, rateKey: "gas_refill" },
        { kind: "labour", name: "Coil cleaning", amountPaise: 50_000 },
      ],
    },
    { now },
  );
  const r = await respondEstimate(c, est.estimateId, true, null, { now });
  return r.totalDuePaise;
}

const invoiceOf = async (bookingId: string) => (await db.select().from(invoices).where(eq(invoices.bookingId, bookingId)))[0] ?? null;

beforeAll(async () => {
  await seedCatalog(db);
  const ac = (await getActiveCategoryBySlug("ac-repair"))!;
  acId = ac.id;
  fee = ac.inspectionFeePaise;
  c = await createTestUser("customer");
  other = await createTestUser("customer");
  const mech = await createTestMechanic("approved", [acId]);
  m = mech;
  created.push(c.userId, other.userId, mech.userId);
  saved = await db.select({ key: appSettings.key, value: appSettings.value }).from(appSettings).where(inArray(appSettings.key, SETTING_KEYS));
  for (const key of SETTING_KEYS) await setting(key, undefined);
  vi.stubEnv("RAZORPAY_KEY_ID", KEY_ID);
  vi.stubEnv("RAZORPAY_KEY_SECRET", SECRET);
});

afterAll(async () => {
  vi.unstubAllEnvs();
  for (const key of SETTING_KEYS) await setting(key, saved.find((s) => s.key === key)?.value);
  await deleteTestUsers(created);
  await db.delete(invoiceCounters).where(inArray(invoiceCounters.financialYear, FAR_YEARS));
  await closeDb();
});

describe("issued with the payment", () => {
  it("cash after an approved estimate: numbered, frozen lines with rate-card names, seller from the settings", async () => {
    await setting("business_address", "Boring Road, Patna 800001");
    await setting("support_phone", "+919876543210");
    const now = new Date();
    const id = await bookingAt("inspecting");
    const total = await approvedRepair(id, now);
    await completeJob(m, id, "cash", total, undefined, { now });

    const inv = (await invoiceOf(id))!;
    expect(inv.number).toMatch(INVOICE_NUMBER);
    expect(inv.number).toBe(`GC/INV/${financialYearOf(now)}/${String(inv.seq).padStart(5, "0")}`);
    expect(inv.amountPaise).toBe(total);
    expect(inv.issuedAt.getTime()).toBe(now.getTime());
    const [payment] = await db.select().from(payments).where(eq(payments.bookingId, id));
    expect(inv.paymentId).toBe(payment!.id);
    expect(inv.details.seller).toEqual({ name: "GharCare", address: "Boring Road, Patna 800001", gstin: "", phone: "+919876543210" });
    expect(inv.details.service).toEqual({ en: "AC Repair", hi: "AC रिपेयर" });
    expect(inv.details.lines).toEqual([
      { kind: "inspection", label: null, text: null, amount_paise: fee },
      { kind: "part", label: { en: expect.stringContaining("Gas refill"), hi: expect.stringContaining("गैस रिफ़िल") }, text: null, amount_paise: 200_000 },
      { kind: "labour", label: null, text: "Coil cleaning", amount_paise: 50_000 },
    ]);
    expect(inv.details.payment).toEqual({ method: "cash", paidTo: "mechanic", paidAt: now.toISOString() });
    expect(inv.details.warrantyDays).toBe(30);
    expect(inv.details.completedAt).toBe(now.toISOString());

    // The booking pages show the number.
    expect((await getBookingForCustomer(c, id)).invoiceNumber).toBe(inv.number);
  });

  it("numbers are consecutive within a year and start again at 1 in the next (31 Mar → 1 Apr IST)", async () => {
    const at = (iso: string) => new Date(iso);
    const ids = [await bookingAt("in_repair"), await bookingAt("in_repair"), await bookingAt("in_repair")];
    await completeJob(m, ids[0]!, "cash", fee, undefined, { now: at("2099-03-31T18:00:00Z") }); // 31 Mar 23:30 IST
    await completeJob(m, ids[1]!, "cash", fee, undefined, { now: at("2099-03-31T18:10:00Z") });
    await completeJob(m, ids[2]!, "cash", fee, undefined, { now: at("2099-03-31T18:30:00Z") }); // 1 Apr 00:00 IST
    const [a, b, n] = await Promise.all(ids.map(invoiceOf));
    expect(a!.financialYear).toBe("2098-99");
    expect(b!.seq).toBe(a!.seq + 1);
    expect(b!.number).toBe(`GC/INV/2098-99/${String(a!.seq + 1).padStart(5, "0")}`);
    expect(n!.financialYear).toBe("2099-00");
    expect(n!.number).toMatch(/^GC\/INV\/2099-00\/\d{5}$/);
  });

  it("recordPayment after a rejected estimate: the inspection fee only, UPI to GharCare", async () => {
    await setting("company_upi_id", "gharcare@okaxis");
    const id = await bookingAt("inspecting");
    const est = await submitEstimate(m, id, { items: [{ kind: "labour", name: "Full service", amountPaise: 90_000 }] });
    await respondEstimate(c, est.estimateId, false, "Too costly");
    expect(await invoiceOf(id)).toBeNull();
    await recordPayment(m, id, "upi_direct", fee, "company");
    const inv = (await invoiceOf(id))!;
    expect(inv.details.lines).toEqual([{ kind: "inspection", label: null, text: null, amount_paise: fee }]);
    expect(inv.details.payment).toMatchObject({ method: "upi_direct", paidTo: "company" });
    await setting("company_upi_id", undefined);
  });

  it("online: nothing at completion, the invoice when the payment is confirmed", async () => {
    const id = await bookingAt("in_repair");
    await completeJob(m, id, "razorpay", fee);
    expect(await invoiceOf(id)).toBeNull();
    const { orderId } = await startOnlinePayment(c, id, { provider });
    const paymentId = `pay_Iv${String(++seq).padStart(10, "0")}`;
    await confirmOnlinePayment(c, id, { orderId, paymentId, signature: hmacSha256Hex(SECRET, `${orderId}|${paymentId}`) }, { provider });
    const inv = (await invoiceOf(id))!;
    expect(inv.details.payment).toMatchObject({ method: "razorpay", paidTo: "company" });
    expect(inv.amountPaise).toBe(fee);
  });

  it("settings changed later don't change an issued invoice; new invoices take the new values", async () => {
    await setting("business_gstin", "10ABCDE1234F1Z5");
    const first = await bookingAt("in_repair");
    await completeJob(m, first, "cash", fee);
    await setting("business_name", "GharCare Services LLP");
    await setting("warranty_days", 45);
    const second = await bookingAt("in_repair");
    await completeJob(m, second, "cash", fee);
    const [a, b] = [(await invoiceOf(first))!, (await invoiceOf(second))!];
    expect(a.details.seller).toMatchObject({ name: "GharCare", gstin: "10ABCDE1234F1Z5" });
    expect(a.details.warrantyDays).toBe(30);
    expect(b.details.seller.name).toBe("GharCare Services LLP");
    expect(b.details.warrantyDays).toBe(45);
    for (const key of ["business_gstin", "business_name", "warranty_days"]) await setting(key, undefined);
  });

  it("an approved amount without its estimate lines becomes one repair line", async () => {
    const id = await bookingAt("in_repair", { approvedEstimatePaise: 10_000, totalDuePaise: fee + 10_000 });
    await completeJob(m, id, "cash", fee + 10_000);
    expect((await invoiceOf(id))!.details.lines.map((l) => [l.kind, l.amount_paise])).toEqual([
      ["inspection", fee],
      ["repair", 10_000],
    ]);
  });

  it("lines that don't add up never block the payment: the booking is paid without an invoice", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    // A total due that staff changed by hand, so fee + repair no longer make it.
    const id = await bookingAt("in_repair", { approvedEstimatePaise: 10_000, totalDuePaise: fee + 20_000 });
    await completeJob(m, id, "cash", fee + 20_000);
    const [row] = await db.select({ paymentStatus: bookings.paymentStatus }).from(bookings).where(eq(bookings.id, id));
    expect(row!.paymentStatus).toBe("paid");
    expect(await invoiceOf(id)).toBeNull();
    expect(spy).toHaveBeenCalledWith("[invoices] not issued", id, expect.stringContaining("≠ payment"));
    await expect(ensureInvoice(id)).rejects.toThrow(/don't match/);
    spy.mockRestore();
  });
});

describe("ensureInvoice (paid before invoices existed)", () => {
  it("issues it now, once; unpaid or unknown bookings are NOT_FOUND", async () => {
    const paidAt = new Date("2026-11-20T06:00:00Z");
    const id = await bookingAt("completed", { completedAt: paidAt, paymentStatus: "paid" });
    const paymentId = uuidv7();
    await db.insert(payments).values({ id: paymentId, bookingId: id, amountPaise: fee, method: "cash", status: "captured", collectedBy: m.userId, paidTo: "mechanic", capturedAt: paidAt, createdAt: paidAt });
    const now = new Date();
    const inv = await ensureInvoice(id, now);
    expect(inv.paymentId).toBe(paymentId);
    expect(inv.issuedAt.getTime()).toBe(now.getTime());
    expect(inv.details.payment.paidAt).toBe(paidAt.toISOString());
    expect((await ensureInvoice(id)).id).toBe(inv.id);

    await rejects(ensureInvoice(await bookingAt("completed", { completedAt: paidAt })), "NOT_FOUND");
    await rejects(ensureInvoice(uuidv7()), "NOT_FOUND");
    // Paid, but no received payment row (a broken record).
    await rejects(ensureInvoice(await bookingAt("completed", { completedAt: paidAt, paymentStatus: "paid" })), "NOT_FOUND");
  });
});

describe("who may read it", () => {
  it("the customer and payment.view staff in the city; everyone else NOT_FOUND", async () => {
    const id = await bookingAt("in_repair");
    await completeJob(m, id, "cash", fee);
    const finance = await createTestStaff("finance");
    const bihar = await createTestStaff("ops_manager", ["Begusarai"]);
    const gaya = await createTestStaff("finance", ["Gaya"]);
    const ops = await createTestStaff("ops_agent");
    created.push(finance.userId, bihar.userId, gaya.userId, ops.userId);

    const mine = await getInvoiceAccess(c, id);
    expect(mine.invoice?.bookingId).toBe(id);
    expect(mine.customer).toEqual({ name: null, address: expect.objectContaining({ city: "Begusarai" }) });
    expect((await getInvoiceAccess(finance, id)).invoice?.id).toBe(mine.invoice!.id);
    expect((await getInvoiceAccess(bihar, id)).paymentStatus).toBe("paid");
    for (const actor of [other, m, gaya, ops]) await rejects(getInvoiceAccess(actor, id), "NOT_FOUND");
    await rejects(getInvoiceAccess(c, uuidv7()), "NOT_FOUND");

    // The admin booking page offers it to payment.view only.
    expect((await getBookingForAdmin(finance, id)).invoice).toEqual({ number: mine.invoice!.number });
    expect((await getBookingForAdmin(ops, id)).invoice).toBeNull();
    // Unpaid: no invoice block, and the access answer says so.
    const unpaid = await bookingAt("assigned");
    expect((await getBookingForAdmin(finance, unpaid)).invoice).toBeNull();
    expect(await getInvoiceAccess(c, unpaid)).toMatchObject({ paymentStatus: "unpaid", invoice: null });
  });
});
