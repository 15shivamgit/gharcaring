import "server-only";
import { and, asc, count, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { isUuid } from "@/lib/db/ids";
import { bookings, coupons, serviceCategories } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";

/*
 * Admin → Coupons reads (P9-T01, 06 §17.1, 09 §6). Staff coupons only: referral rewards (owner_id)
 * belong to one customer and aren't edited here. "Uses" = bookings with the coupon, not cancelled.
 */

function requireCoupons(actor: Actor) {
  if (!hasPermission(actor, "coupon.manage")) throw new AppError("FORBIDDEN");
}

async function usesOf(ids: string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const rows = await requireDb()
    .select({ id: bookings.couponId, n: count() })
    .from(bookings)
    .where(and(inArray(bookings.couponId, ids), ne(bookings.status, "cancelled")))
    .groupBy(bookings.couponId);
  return new Map(rows.map((r) => [r.id as string, r.n]));
}

export async function listCouponsForAdmin(actor: Actor) {
  requireCoupons(actor);
  const rows = await requireDb().select().from(coupons).where(isNull(coupons.ownerId)).orderBy(desc(coupons.createdAt), asc(coupons.code));
  const uses = await usesOf(rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, uses: uses.get(r.id) ?? 0 }));
}

export type AdminCouponRow = Awaited<ReturnType<typeof listCouponsForAdmin>>[number];

/** One staff coupon with its last 20 bookings. */
export async function getCouponForAdmin(actor: Actor, id: string) {
  requireCoupons(actor);
  if (!isUuid(id)) throw new AppError("NOT_FOUND");
  const [coupon] = await requireDb()
    .select()
    .from(coupons)
    .where(and(eq(coupons.id, id), isNull(coupons.ownerId)))
    .limit(1);
  if (!coupon) throw new AppError("NOT_FOUND");
  const recent = await requireDb()
    .select({ id: bookings.id, code: bookings.code, status: bookings.status, discountPaise: bookings.discountPaise, createdAt: bookings.createdAt })
    .from(bookings)
    .where(eq(bookings.couponId, id))
    .orderBy(desc(bookings.createdAt))
    .limit(20);
  const uses = await usesOf([id]);
  return { ...coupon, uses: uses.get(id) ?? 0, recent };
}

/** The repair services a coupon can be limited to (scrap pickups never take one, 06 §17.1). */
export async function listCouponServices(actor: Actor) {
  requireCoupons(actor);
  return requireDb()
    .select({ id: serviceCategories.id, nameEn: serviceCategories.nameEn, nameHi: serviceCategories.nameHi })
    .from(serviceCategories)
    .where(eq(serviceCategories.kind, "repair"))
    .orderBy(asc(serviceCategories.sortOrder), asc(serviceCategories.nameEn));
}

export type CouponService = Awaited<ReturnType<typeof listCouponServices>>[number];
