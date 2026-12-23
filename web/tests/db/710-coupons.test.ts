import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { adminAuditLog, bookings, coupons, invoices, mechanicLedger, serviceCategories } from "@/lib/db/schema";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { createAddress } from "@/lib/data/addresses";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getCouponForAdmin, listCouponServices, listCouponsForAdmin } from "@/lib/data/coupons";
import { cancelBooking, createBooking } from "@/lib/services/bookings";
import { checkCoupon, saveCoupon } from "@/lib/services/coupons";
import { completeJob, recordPayment, respondEstimate, submitEstimate } from "@/lib/services/jobs";
import type { CouponValues } from "@/lib/validation/coupons";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// P9-T01 (06 §17.1, ADR-040): staff coupons — saved by staff, checked in the wizard, applied in the
// booking transaction, recomputed at the estimate, paid by GharCare on the partner's ledger.

const db = requireDb();
const created: string[] = [];
const DAY = addDays(todayIST(), 1);
const TAG = uuidv7().replace(/-/g, "").slice(-6).toUpperCase();
const code = (name: string) => `${name}${TAG}`;

let acId: string;
let fee: number;
let otherId: string; // another repair service
let scrapId: string;
let m: Actor;
let manager: Actor;
let agent: Actor;

type Customer = Actor & { addressId: string };

async function customer(): Promise<Customer> {
  const user = await createTestUser("customer");
  created.push(user.userId);
  const address = await createAddress(user, { label: "Home", line1: "Ward 7", area: "Ulao", city: "Begusarai", pincode: "851134", lat: 25.4182, lng: 86.1272 });
  return { ...user, addressId: address.id };
}

async function rejects(p: Promise<unknown>, want: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === want);
}

const values = (over: Partial<CouponValues> = {}): CouponValues => ({
  code: code("FLAT"),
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
  ...over,
});

async function coupon(over: Partial<CouponValues> = {}): Promise<string> {
  return (await saveCoupon(manager, null, values(over))).id;
}

const book = (c: Customer, couponCode: string | null, categoryId = acId) =>
  createBooking(c, { categoryId, addressId: c.addressId, scheduledDate: DAY, timeSlot: "12_15", issueTags: [], couponCode });
const booking = async (id: string) => (await db.select().from(bookings).where(eq(bookings.id, id)))[0]!;
const ledgerOf = async (id: string) =>
  Object.fromEntries((await db.select().from(mechanicLedger).where(eq(mechanicLedger.bookingId, id))).map((e) => [e.entryType, e.amountPaise]));
const atInspecting = (id: string) => db.update(bookings).set({ status: "inspecting", mechanicId: m.userId }).where(eq(bookings.id, id));
const percentOf = async (id: string) => {
  const [row] = await db.select({ note: mechanicLedger.note }).from(mechanicLedger).where(and(eq(mechanicLedger.bookingId, id), eq(mechanicLedger.entryType, "commission")));
  return Number(row!.note!.replace("%", ""));
};

beforeAll(async () => {
  await seedCatalog(db);
  const ac = (await getActiveCategoryBySlug("ac-repair"))!;
  acId = ac.id;
  fee = ac.inspectionFeePaise;
  otherId = (await getActiveCategoryBySlug("fridge-repair"))!.id;
  // An active scrap pickup (the seeded one is off): coupons never apply to it.
  scrapId = uuidv7();
  await db.insert(serviceCategories).values({
    id: scrapId,
    slug: `coupon-scrap-${TAG.toLowerCase()}`,
    nameEn: "Scrap test",
    nameHi: "कबाड़ टेस्ट",
    descriptionEn: "Test",
    descriptionHi: "टेस्ट",
    icon: "scrap",
    inspectionFeePaise: 0,
    commonIssues: [],
    rateCard: [],
    kind: "scrap",
    buyRates: [],
    isActive: true,
    sortOrder: 999,
  });
  m = await createTestMechanic("approved", [acId]);
  manager = await createTestStaff("ops_manager");
  agent = await createTestStaff("ops_agent");
  created.push(m.userId, manager.userId, agent.userId);
});

afterAll(async () => {
  await deleteTestUsers(created);
  await db.delete(serviceCategories).where(eq(serviceCategories.id, scrapId));
  await closeDb();
});

describe("Admin → Coupons (saveCoupon + reads)", () => {
  it("only coupon.manage; codes are unique; repair services only; audited", async () => {
    await rejects(saveCoupon(agent, null, values({ code: code("NOPE") })), "FORBIDDEN");
    const id = await coupon({ code: code("SAVE"), note: "Diwali" });
    await rejects(saveCoupon(manager, null, values({ code: code("SAVE") })), "COUPON_CODE_TAKEN");
    await rejects(saveCoupon(manager, null, values({ code: code("SCRAP"), categoryIds: [scrapId] })), "VALIDATION");

    await saveCoupon(manager, id, values({ code: code("SAVE2"), categoryIds: [acId], active: false }));
    expect((await getCouponForAdmin(manager, id)).code).toBe(code("SAVE2"));
    await rejects(saveCoupon(manager, uuidv7(), values({ code: code("GHOST") })), "NOT_FOUND");

    const audit = await db.select({ action: adminAuditLog.action }).from(adminAuditLog).where(eq(adminAuditLog.targetId, id));
    expect(audit.map((a) => a.action).sort()).toEqual(["coupon.create", "coupon.update"]);

    const list = await listCouponsForAdmin(manager);
    expect(list.find((c) => c.id === id)).toMatchObject({ code: code("SAVE2"), uses: 0, active: false });
    const services = await listCouponServices(manager);
    expect(services.some((s) => s.id === acId)).toBe(true);
    expect(services.some((s) => s.id === scrapId)).toBe(false);
    await rejects(listCouponsForAdmin(agent), "FORBIDDEN");
    await rejects(getCouponForAdmin(manager, "nope"), "NOT_FOUND");
  });

  it("a referral reward (owner_id) isn't listed or edited by staff", async () => {
    const owner = await customer();
    const id = uuidv7();
    await db.insert(coupons).values({ id, code: code("RW"), kind: "flat", value: 5_000, categoryIds: [], ownerId: owner.userId, maxUses: 1 });
    expect((await listCouponsForAdmin(manager)).some((c) => c.id === id)).toBe(false);
    await rejects(getCouponForAdmin(manager, id), "NOT_FOUND");
    await rejects(saveCoupon(manager, id, values({ code: code("RW") })), "NOT_FOUND");
    // Only its owner can use it.
    await rejects(checkCoupon(await customer(), code("RW"), acId), "COUPON_INVALID");
    expect((await checkCoupon(owner, code("rw"), acId)).discountPaise).toBe(Math.min(5_000, fee));
  });
});

describe("the wizard's check (checkCoupon)", () => {
  it("answers the discount on the visit fee, or why not", async () => {
    const c = await customer();
    await coupon({ code: code("CHK") });
    await coupon({ code: code("OLD"), validUntil: addDays(todayIST(), -1) });
    await coupon({ code: code("SOON"), validFrom: addDays(todayIST(), 2) });
    await coupon({ code: code("FRIDGE"), categoryIds: [otherId] });
    await coupon({ code: code("OFF"), active: false });

    expect(await checkCoupon(c, ` ${code("chk")} `, acId)).toMatchObject({ code: code("CHK"), discountPaise: Math.min(5_000, fee) });
    await rejects(checkCoupon(c, code("OLD"), acId), "COUPON_EXPIRED");
    await rejects(checkCoupon(c, code("SOON"), acId), "COUPON_INVALID");
    await rejects(checkCoupon(c, code("FRIDGE"), acId), "COUPON_SERVICE");
    await rejects(checkCoupon(c, code("CHK"), scrapId), "COUPON_SERVICE");
    await rejects(checkCoupon(c, code("OFF"), acId), "COUPON_INVALID");
    await rejects(checkCoupon(c, "NOSUCHCODE", acId), "COUPON_INVALID");
    await rejects(checkCoupon(c, "a!", acId), "COUPON_INVALID");
    await rejects(checkCoupon(c, 7, acId), "COUPON_INVALID");
    await rejects(checkCoupon(c, code("CHK"), uuidv7()), "NOT_FOUND");
    await rejects(checkCoupon(manager, code("CHK"), acId), "FORBIDDEN");
  });
});

describe("booking with a coupon", () => {
  it("saves the snapshot and the discount; once per customer; a use limit; cancelling gives the use back", async () => {
    const id = await coupon({ code: code("ONCE"), maxUses: 1 });
    const [a, b] = [await customer(), await customer()];
    const first = await book(a, code("once"));
    expect(await booking(first.id)).toMatchObject({
      couponId: id,
      coupon: { code: code("ONCE"), kind: "flat", value: 5_000, maxPaise: null },
      discountPaise: Math.min(5_000, fee),
      totalDuePaise: fee - Math.min(5_000, fee),
    });
    await rejects(book(a, code("ONCE")), "COUPON_USED");
    await rejects(book(b, code("ONCE")), "COUPON_LIMIT");
    expect((await getCouponForAdmin(manager, id)).uses).toBe(1);
    // A used code can't be renamed, but its other fields can change.
    await rejects(saveCoupon(manager, id, values({ code: code("RENAMED"), maxUses: 1 })), "COUPON_CODE_LOCKED");

    await cancelBooking(a, first.id, "changed_mind");
    expect(await booking(first.id)).toMatchObject({ status: "cancelled", discountPaise: 0 });
    const second = await book(b, code("ONCE"));
    expect((await booking(second.id)).discountPaise).toBe(Math.min(5_000, fee));
    const detail = await getCouponForAdmin(manager, id);
    expect(detail.uses).toBe(1);
    expect(detail.recent.map((r) => r.id).sort()).toEqual([first.id, second.id].sort());
    // A booking without a code has no coupon.
    expect(await booking((await book(a, null)).id)).toMatchObject({ couponId: null, coupon: null, discountPaise: 0, totalDuePaise: fee });
  });

  it("first booking only: not for a customer who already has a booking (cancelled ones don't count)", async () => {
    await coupon({ code: code("FIRST"), firstBookingOnly: true });
    const c = await customer();
    const plain = await book(c, null);
    await rejects(book(c, code("FIRST")), "COUPON_FIRST_BOOKING");
    await cancelBooking(c, plain.id, "changed_mind");
    expect((await booking((await book(c, code("FIRST"))).id)).coupon?.code).toBe(code("FIRST"));
  });

  it("the same refusals as the wizard, inside the booking transaction", async () => {
    const c = await customer();
    await rejects(book(c, "NOSUCHCODE"), "COUPON_INVALID");
    await coupon({ code: code("ACONLY"), categoryIds: [acId] });
    await rejects(book(c, code("ACONLY"), otherId), "COUPON_SERVICE");
  });
});

describe("estimate, payment, ledger and invoice", () => {
  it("a % coupon is worked out again on fee + repair; GharCare pays it on the ledger; the invoice shows it", async () => {
    await coupon({ code: code("TEN"), kind: "percent", value: 10, maxDiscountPaise: 30_000 });
    const c = await customer();
    const { id } = await book(c, code("TEN"));
    const tenth = (paise: number) => Math.round(paise / 1_000) * 100; // 10 %, whole rupees
    expect((await booking(id)).discountPaise).toBe(tenth(fee));

    await atInspecting(id);
    const sent = await submitEstimate(m, id, { items: [{ kind: "labour", name: "Gas refill", amountPaise: 150_000 }] });
    await respondEstimate(c, sent.estimateId, true);
    const bill = fee + 150_000;
    const discount = Math.min(tenth(bill), 30_000);
    expect(await booking(id)).toMatchObject({ status: "in_repair", discountPaise: discount, totalDuePaise: bill - discount });

    await completeJob(m, id, "cash", bill - discount);
    const ledger = await ledgerOf(id);
    const commission = Math.round((bill * (await percentOf(id))) / 100);
    expect(ledger).toEqual({ job_earning: bill - discount, discount_credit: discount, commission: -commission, collected: -(bill - discount) });
    // The partner ends where they would without the coupon: cash in hand + balance = bill − commission.
    expect(bill - discount + Object.values(ledger).reduce((s, v) => s + v, 0)).toBe(bill - commission);

    const [invoice] = await db.select().from(invoices).where(eq(invoices.bookingId, id));
    expect(invoice!.amountPaise).toBe(bill - discount);
    expect(invoice!.details.lines.at(-1)).toEqual({ kind: "discount", label: null, text: code("TEN"), amount_paise: discount });
  });

  it("a rejected estimate leaves the discount on the fee; a coupon covering the whole fee completes with ₹0", async () => {
    await coupon({ code: code("FREE"), value: 500_000 });
    const c = await customer();
    const { id } = await book(c, code("FREE"));
    expect(await booking(id)).toMatchObject({ discountPaise: fee, totalDuePaise: 0 });

    await atInspecting(id);
    const sent = await submitEstimate(m, id, { items: [{ kind: "labour", name: "Coil", amountPaise: 80_000 }] });
    await respondEstimate(c, sent.estimateId, false);
    expect(await booking(id)).toMatchObject({ status: "completed", discountPaise: fee, totalDuePaise: 0 });

    await recordPayment(m, id, "cash", 0);
    const commission = Math.round((fee * (await percentOf(id))) / 100);
    // Nothing paid, nothing collected: GharCare's credit less its commission.
    expect(await ledgerOf(id)).toEqual({ discount_credit: fee, commission: -commission });
    const [invoice] = await db.select().from(invoices).where(eq(invoices.bookingId, id));
    expect(invoice!.amountPaise).toBe(0);
    expect(invoice!.details.lines.map((l) => [l.kind, l.amount_paise])).toEqual([
      ["inspection", fee],
      ["discount", fee],
    ]);
  });
});
