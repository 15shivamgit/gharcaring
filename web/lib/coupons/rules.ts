import type { ErrorCode } from "@/lib/errors";
import type { Coupon, CouponSnapshot } from "@/lib/db/schema/coupons";
import type { ServiceKind } from "@/lib/db/schema/enums";

/*
 * Coupon rules (P9-T01, 06 §17.1, ADR-040) — pure, so the wizard, the booking transaction and
 * the tests agree on them.
 */

export const COUPON_CODE_RE = /^[A-Z0-9]{4,20}$/;
/** Referral codes (`REF…`) and referral rewards (`RW…`) are made by the app, never by staff (06 §17.2). */
export const RESERVED_PREFIXES = ["REF", "RW"] as const;
export const MAX_FLAT_PAISE = 500_000; // ₹5,000
export const COUPON_NOTE_MAX = 200;

/** What the customer typed → the stored form: no spaces, upper-case. */
export function normalizeCode(raw: string): string {
  return raw.replace(/\s+/g, "").toUpperCase();
}

export function isReservedCode(code: string): boolean {
  return RESERVED_PREFIXES.some((p) => code.startsWith(p));
}

/** A–Z and 2–9 without the look-alikes I, O, 0, 1 (32 characters, so a byte maps without bias). */
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** A customer's referral code (P9-T02, 06 §17.2): `REF` + 6. */
export const REFERRAL_CODE_RE = /^REF[A-HJ-NP-Z2-9]{6}$/;

export function isReferralCode(code: string): boolean {
  return code.startsWith("REF");
}

/** `prefix` + `length` random characters of CODE_ALPHABET: `REF` + 6 for a customer, `RW` + 8 for a reward coupon. */
export function randomCode(prefix: string, length: number, bytes: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  return prefix + Array.from(bytes(length), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

export function snapshotOf(coupon: Pick<Coupon, "code" | "kind" | "value" | "maxDiscountPaise">): CouponSnapshot {
  return { code: coupon.code, kind: coupon.kind, value: coupon.value, maxPaise: coupon.kind === "percent" ? coupon.maxDiscountPaise : null };
}

/** The visit's own bill: visit fee + approved estimate (never a carried late-cancel fee). */
export function billOf(b: { inspectionFeePaise: number; approvedEstimatePaise: number | null }): number {
  return b.inspectionFeePaise + (b.approvedEstimatePaise ?? 0);
}

/** The discount on a bill: flat → min(value, bill); percent → min(bill × value / 100 in whole rupees, cap). */
export function discountFor(coupon: CouponSnapshot | null, billPaise: number): number {
  if (!coupon || billPaise <= 0) return 0;
  if (coupon.kind === "flat") return Math.min(coupon.value, billPaise);
  // Whole rupees, so the partner never has paise to collect in cash.
  const off = Math.round((billPaise * coupon.value) / 10_000) * 100;
  return Math.min(off, coupon.maxPaise ?? billPaise, billPaise);
}

/** 06 §17.1: `total_due = bill + carried fees − discount`, with the discount worked out on this bill. */
export function dueWith(
  b: { inspectionFeePaise: number; approvedEstimatePaise: number | null; cancellationFeePaise: number; coupon: CouponSnapshot | null },
): { discountPaise: number; totalDuePaise: number } {
  const bill = billOf(b);
  const discountPaise = discountFor(b.coupon, bill);
  return { discountPaise, totalDuePaise: bill + b.cancellationFeePaise - discountPaise };
}

export type CouponContext = {
  customerId: string;
  categoryId: string;
  serviceKind: ServiceKind;
  /** Today in IST, `YYYY-MM-DD`. */
  today: string;
  /** The customer's bookings that aren't cancelled (this new one not included). */
  activeBookings: number;
  /** Of those, how many used this coupon. */
  usedByCustomer: number;
  /** Bookings (any customer, not cancelled) that used this coupon. */
  uses: number;
};

/** Why this coupon can't be used for this booking, in the order of 06 §17.1, or null when it can. */
export function couponProblem(
  coupon: Pick<Coupon, "active" | "ownerId" | "validFrom" | "validUntil" | "categoryIds" | "firstBookingOnly" | "maxUses">,
  ctx: CouponContext,
): ErrorCode | null {
  if (!coupon.active || (coupon.ownerId !== null && coupon.ownerId !== ctx.customerId)) return "COUPON_INVALID";
  if (coupon.validFrom && ctx.today < coupon.validFrom) return "COUPON_INVALID";
  if (coupon.validUntil && ctx.today > coupon.validUntil) return "COUPON_EXPIRED";
  if (ctx.serviceKind !== "repair" || (coupon.categoryIds.length > 0 && !coupon.categoryIds.includes(ctx.categoryId))) return "COUPON_SERVICE";
  if (coupon.firstBookingOnly && ctx.activeBookings > 0) return "COUPON_FIRST_BOOKING";
  if (ctx.usedByCustomer > 0) return "COUPON_USED";
  if (coupon.maxUses !== null && ctx.uses >= coupon.maxUses) return "COUPON_LIMIT";
  return null;
}
