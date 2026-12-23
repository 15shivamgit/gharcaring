import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { appSettings, bookings, coupons, profiles, referrals, serviceCategories } from "@/lib/db/schema";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { createAddress } from "@/lib/data/addresses";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { listOwnRewards } from "@/lib/data/referrals";
import { cancelBooking, createBooking } from "@/lib/services/bookings";
import { checkCoupon } from "@/lib/services/coupons";
import { completeJob, recordPayment, respondEstimate, submitEstimate } from "@/lib/services/jobs";
import { ensureReferralCode, monthStartIST, rewardReferral } from "@/lib/services/referrals";
import { REFERRAL_CODE_RE } from "@/lib/coupons/rules";
import type { SettingKey } from "@/lib/settings/registry";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P9-T02 (06 §17.2, ADR-040): a friend's REF code gives a new customer a discount on their first
// booking; when it's paid the friend gets a one-use RW reward coupon, up to a monthly cap.

const db = requireDb();
const created: string[] = [];
const DAY = addDays(todayIST(), 1);
const KEYS: SettingKey[] = ["referral_enabled", "referral_new_discount_paise", "referral_reward_paise", "referral_reward_valid_days", "referral_monthly_cap"];

let acId: string;
let fee: number;
let scrapId: string;
let m: Actor;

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

const set = (key: SettingKey, value: unknown) => db.insert(appSettings).values({ key, value }).onDuplicateKeyUpdate({ set: { value } });
const book = (c: Customer, couponCode: string | null, categoryId = acId) =>
  createBooking(c, { categoryId, addressId: c.addressId, scheduledDate: DAY, timeSlot: "12_15", issueTags: [], couponCode });
const booking = async (id: string) => (await db.select().from(bookings).where(eq(bookings.id, id)))[0]!;
const referralOf = async (bookingId: string) => (await db.select().from(referrals).where(eq(referrals.bookingId, bookingId)))[0] ?? null;

/** Through inspection and an approved ₹1,000 estimate, then paid in cash. */
async function payWithRepair(c: Customer, id: string) {
  await db.update(bookings).set({ status: "inspecting", mechanicId: m.userId }).where(eq(bookings.id, id));
  const sent = await submitEstimate(m, id, { items: [{ kind: "labour", name: "Coil", amountPaise: 100_000 }] });
  await respondEstimate(c, sent.estimateId, true);
  await completeJob(m, id, "cash", (await booking(id)).totalDuePaise);
}

beforeAll(async () => {
  await seedCatalog(db);
  const ac = (await getActiveCategoryBySlug("ac-repair"))!;
  acId = ac.id;
  fee = ac.inspectionFeePaise;
  scrapId = uuidv7();
  await db.insert(serviceCategories).values({
    id: scrapId,
    slug: `referral-scrap-${scrapId.slice(-8)}`,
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
  created.push(m.userId);
  await db.delete(appSettings).where(inArray(appSettings.key, KEYS));
});

afterAll(async () => {
  await db.delete(appSettings).where(inArray(appSettings.key, KEYS));
  await deleteTestUsers(created);
  await db.delete(serviceCategories).where(eq(serviceCategories.id, scrapId));
  await closeDb();
});

describe("the referral code", () => {
  it("is made once, REF + 6, customers only; a clash tries another", async () => {
    const a = await customer();
    const code = await ensureReferralCode(a);
    expect(code).toMatch(REFERRAL_CODE_RE);
    expect(await ensureReferralCode(a)).toBe(code);
    await rejects(ensureReferralCode(m), "FORBIDDEN");

    const b = await customer();
    const tries = [code, "REFZZZ999"];
    expect(await ensureReferralCode(b, { code: () => tries.shift()! })).toBe("REFZZZ999");
    await db.update(profiles).set({ referralCode: null }).where(eq(profiles.id, b.userId));
  });
});

describe("using a friend's code", () => {
  it("only while referrals are on; a real, active customer's code; not your own; repair only; first booking only", async () => {
    const friend = await customer();
    const code = await ensureReferralCode(friend);
    const c = await customer();
    await rejects(checkCoupon(c, code, acId), "COUPON_INVALID"); // off by default
    await set("referral_enabled", true);

    expect(await checkCoupon(c, code.toLowerCase(), acId)).toMatchObject({ code, discountPaise: Math.min(5_000, fee), snapshot: { kind: "flat", value: 5_000 } });
    await set("referral_new_discount_paise", 3_000);
    expect((await checkCoupon(c, code, acId)).discountPaise).toBe(3_000);
    await rejects(checkCoupon(friend, code, acId), "REFERRAL_SELF");
    await rejects(checkCoupon(c, "REFZZZZZZ", acId), "COUPON_INVALID");
    await rejects(checkCoupon(c, "REF1", acId), "COUPON_INVALID");
    await rejects(checkCoupon(c, code, scrapId), "COUPON_SERVICE");

    await db.update(profiles).set({ isBlocked: true }).where(eq(profiles.id, friend.userId));
    await rejects(checkCoupon(c, code, acId), "COUPON_INVALID");
    await db.update(profiles).set({ isBlocked: false }).where(eq(profiles.id, friend.userId));

    await book(c, null);
    await rejects(checkCoupon(c, code, acId), "COUPON_FIRST_BOOKING");
    await db.delete(appSettings).where(eq(appSettings.key, "referral_new_discount_paise"));
  });

  it("a booking keeps the discount and a pending referral; cancelling frees the code again", async () => {
    await set("referral_enabled", true);
    const friend = await customer();
    const code = await ensureReferralCode(friend);
    const c = await customer();
    const first = await book(c, code);
    expect(await booking(first.id)).toMatchObject({
      couponId: null,
      coupon: { code, kind: "flat", value: 5_000, maxPaise: null },
      discountPaise: Math.min(5_000, fee),
      totalDuePaise: fee - Math.min(5_000, fee),
    });
    expect(await referralOf(first.id)).toMatchObject({ referrerId: friend.userId, refereeId: c.userId, status: "pending", rewardCouponId: null });
    await rejects(book(c, code), "COUPON_FIRST_BOOKING");

    await cancelBooking(c, first.id, "changed_mind");
    expect(await referralOf(first.id)).toBeNull();
    const again = await book(c, code);
    expect((await referralOf(again.id))?.status).toBe("pending");
  });
});

describe("the friend's reward", () => {
  it("a one-use RW coupon when the booking is paid; only the friend can use it", async () => {
    await set("referral_enabled", true);
    const friend = await customer();
    const code = await ensureReferralCode(friend);
    const c = await customer();
    const { id } = await book(c, code);
    await payWithRepair(c, id);

    const ref = (await referralOf(id))!;
    expect(ref.status).toBe("rewarded");
    const [reward] = await db.select().from(coupons).where(eq(coupons.id, ref.rewardCouponId!));
    expect(reward).toMatchObject({ kind: "flat", value: 5_000, maxUses: 1, ownerId: friend.userId, validFrom: todayIST(), validUntil: addDays(todayIST(), 89), categoryIds: [] });
    expect(reward!.code).toMatch(/^RW[A-HJ-NP-Z2-9]{8}$/);

    await rejects(checkCoupon(c, reward!.code, acId), "COUPON_INVALID");
    expect((await checkCoupon(friend, reward!.code, acId)).discountPaise).toBe(Math.min(5_000, fee));
    expect(await listOwnRewards(friend)).toEqual([{ id: reward!.id, code: reward!.code, value: 5_000, validUntil: reward!.validUntil, used: false }]);
    await book(friend, reward!.code);
    expect((await listOwnRewards(friend))[0]!.used).toBe(true);
    await rejects(listOwnRewards(m), "FORBIDDEN");
    expect(await listOwnRewards(c)).toEqual([]);
  });

  it("past the monthly cap: capped, no coupon (paid after a rejected estimate)", async () => {
    await set("referral_enabled", true);
    await set("referral_monthly_cap", 0);
    const friend = await customer();
    const code = await ensureReferralCode(friend);
    const c = await customer();
    const { id } = await book(c, code);
    await db.update(bookings).set({ status: "inspecting", mechanicId: m.userId }).where(eq(bookings.id, id));
    const sent = await submitEstimate(m, id, { items: [{ kind: "labour", name: "Coil", amountPaise: 100_000 }] });
    await respondEstimate(c, sent.estimateId, false);
    await recordPayment(m, id, "cash", (await booking(id)).totalDuePaise);
    expect(await referralOf(id)).toMatchObject({ status: "capped", rewardCouponId: null });
    expect((await referralOf(id))!.rewardedAt).not.toBeNull();
    expect(await listOwnRewards(friend)).toEqual([]);
    await db.delete(appSettings).where(eq(appSettings.key, "referral_monthly_cap"));
  });

  it("a ₹0 reward setting rewards without a coupon; nothing for a booking without a referral or already handled", async () => {
    await set("referral_enabled", true);
    await set("referral_reward_paise", 0);
    const friend = await customer();
    const code = await ensureReferralCode(friend);
    const c = await customer();
    const { id } = await book(c, code);
    const now = new Date();
    const row = await booking(id);
    expect(await db.transaction((tx) => rewardReferral(tx, row, now))).toBe("rewarded");
    expect(await referralOf(id)).toMatchObject({ status: "rewarded", rewardCouponId: null });
    expect(await db.transaction((tx) => rewardReferral(tx, row, now))).toBeNull();
    expect(await db.transaction((tx) => rewardReferral(tx, { ...row, status: "cancelled" }, now))).toBeNull();
    expect(await db.transaction((tx) => rewardReferral(tx, { ...row, inspectionFeePaise: 0, approvedEstimatePaise: null }, now))).toBeNull();
    await db.delete(appSettings).where(eq(appSettings.key, "referral_reward_paise"));
  });

  it("the cap counts this India month only", () => {
    expect(monthStartIST(new Date("2026-12-31T20:00:00Z")).toISOString()).toBe("2026-12-31T18:30:00.000Z"); // 1 Jan IST
    expect(monthStartIST(new Date("2026-12-10T04:30:00Z")).toISOString()).toBe("2026-11-30T18:30:00.000Z");
  });
});
