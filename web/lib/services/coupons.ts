import "server-only";
import { and, count, eq, inArray, ne } from "drizzle-orm";
import { requireDb, type Db, type Tx } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { bookings, coupons, profiles, referrals, serviceCategories, type CouponSnapshot } from "@/lib/db/schema";
import type { ServiceKind } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { todayIST } from "@/lib/utils/dates";
import { COUPON_CODE_RE, couponProblem, discountFor, isReferralCode, normalizeCode, REFERRAL_CODE_RE, snapshotOf } from "@/lib/coupons/rules";
import type { CouponValues } from "@/lib/validation/coupons";
import { writeAudit } from "./audit";
import { settingIn } from "./referrals";

/*
 * Coupons (P9-T01, 06 §17.1, ADR-040): staff save them; the customer's wizard checks a code
 * (`checkCoupon`) and `createBooking` applies it again inside the booking transaction
 * (`couponForBooking`, coupon row locked so a use limit can't be passed twice at once). A friend's
 * `REF…` code (P9-T02, 06 §17.2) goes through the same field: a flat discount with no coupon row.
 */

type Db_ = Db | Tx;
type CategoryRef = { id: string; kind: ServiceKind; fee: number };

const notCancelled = ne(bookings.status, "cancelled");

async function countOf(db: Db_, where: ReturnType<typeof and>): Promise<number> {
  const [row] = await db.select({ n: count() }).from(bookings).where(where);
  return row?.n ?? 0;
}

type CodeArgs = { customerId: string; code: string; category: CategoryRef; now: Date; lock: boolean };
/** What a code puts on a booking: a coupon (`couponId`) or a friend's referral (`referrerId`). */
export type AppliedCode = { couponId: string | null; snapshot: CouponSnapshot; referrerId: string | null };

/** The coupon or referral for this code, checked for this customer and service; `lock` inside the booking transaction. */
async function resolveCoupon(db: Db_, args: CodeArgs): Promise<AppliedCode> {
  const code = normalizeCode(args.code);
  if (!COUPON_CODE_RE.test(code)) throw new AppError("COUPON_INVALID");
  if (isReferralCode(code)) return resolveReferral(db, { ...args, code });
  const query = db.select().from(coupons).where(eq(coupons.code, code)).limit(1);
  const [coupon] = args.lock ? await query.for("update") : await query;
  if (!coupon) throw new AppError("COUPON_INVALID");
  const mine = eq(bookings.customerId, args.customerId);
  const problem = couponProblem(coupon, {
    customerId: args.customerId,
    categoryId: args.category.id,
    serviceKind: args.category.kind,
    today: todayIST(args.now),
    activeBookings: await countOf(db, and(mine, notCancelled)),
    usedByCustomer: await countOf(db, and(mine, eq(bookings.couponId, coupon.id), notCancelled)),
    uses: coupon.maxUses === null ? 0 : await countOf(db, and(eq(bookings.couponId, coupon.id), notCancelled)),
  });
  if (problem) throw new AppError(problem);
  return { couponId: coupon.id, snapshot: snapshotOf(coupon), referrerId: null };
}

/** A friend's code (06 §17.2): referrals on, a real customer, not yours, your first booking, never referred before. */
async function resolveReferral(db: Db_, args: CodeArgs): Promise<AppliedCode> {
  if (!REFERRAL_CODE_RE.test(args.code) || !(await settingIn(db, "referral_enabled"))) throw new AppError("COUPON_INVALID");
  const [friend] = await db
    .select({ id: profiles.id, role: profiles.role, isBlocked: profiles.isBlocked, deletedAt: profiles.deletedAt })
    .from(profiles)
    .where(eq(profiles.referralCode, args.code))
    .limit(1);
  if (!friend || friend.role !== "customer" || friend.isBlocked || friend.deletedAt) throw new AppError("COUPON_INVALID");
  if (friend.id === args.customerId) throw new AppError("REFERRAL_SELF");
  if (args.category.kind !== "repair") throw new AppError("COUPON_SERVICE");
  if (await countOf(db, and(eq(bookings.customerId, args.customerId), notCancelled))) throw new AppError("COUPON_FIRST_BOOKING");
  const [before] = await db.select({ id: referrals.id }).from(referrals).where(eq(referrals.refereeId, args.customerId)).limit(1);
  if (before) throw new AppError("COUPON_USED");
  const value = await settingIn(db, "referral_new_discount_paise");
  return { couponId: null, snapshot: { code: args.code, kind: "flat", value, maxPaise: null }, referrerId: friend.id };
}

export type CouponCheck = { code: string; discountPaise: number; snapshot: CouponSnapshot };

/** The wizard's Apply (06 §17.1): is this code good for this service, and what's off the visit fee? */
export async function checkCoupon(actor: Actor, rawCode: unknown, categoryId: unknown, { now = new Date() } = {}): Promise<CouponCheck> {
  if (actor.role !== "customer") throw new AppError("FORBIDDEN");
  if (typeof rawCode !== "string" || rawCode.length > 40 || typeof categoryId !== "string") throw new AppError("COUPON_INVALID");
  const db = requireDb();
  const [category] = await db
    .select({ id: serviceCategories.id, kind: serviceCategories.kind, fee: serviceCategories.inspectionFeePaise })
    .from(serviceCategories)
    .where(and(eq(serviceCategories.id, categoryId), eq(serviceCategories.isActive, true)))
    .limit(1);
  if (!category) throw new AppError("NOT_FOUND", "category");
  const { snapshot } = await resolveCoupon(db, { customerId: actor.userId, code: rawCode, category, now, lock: false });
  return { code: snapshot.code, discountPaise: discountFor(snapshot, category.kind === "scrap" ? 0 : category.fee), snapshot };
}

/** Inside `createBooking`'s transaction: the coupon to put on the new booking (06 §17.1). */
export async function couponForBooking(
  tx: Tx,
  args: { customerId: string; code: string; category: CategoryRef; now: Date },
): Promise<AppliedCode> {
  return resolveCoupon(tx, { ...args, lock: true });
}

// ── Staff ─────────────────────────────────────────────────────────────────────

function requireCoupons(actor: Actor) {
  if (!hasPermission(actor, "coupon.manage")) throw new AppError("FORBIDDEN");
}

async function checkCategories(tx: Tx, ids: string[]) {
  if (ids.length === 0) return;
  const rows = await tx
    .select({ id: serviceCategories.id })
    .from(serviceCategories)
    .where(and(inArray(serviceCategories.id, ids), eq(serviceCategories.kind, "repair")));
  if (rows.length !== ids.length) throw new AppError("VALIDATION", "categoryIds");
}

/** Admin → Coupons: create (`id` null) or update. A code can't change once a booking used it. */
export async function saveCoupon(actor: Actor, id: string | null, values: CouponValues): Promise<{ id: string }> {
  requireCoupons(actor);
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      await checkCategories(tx, values.categoryIds);
      const [clash] = await tx.select({ id: coupons.id }).from(coupons).where(eq(coupons.code, values.code)).limit(1);
      if (clash && clash.id !== id) throw new AppError("COUPON_CODE_TAKEN");

      if (!id) {
        const newId = uuidv7();
        await tx.insert(coupons).values({ id: newId, ...values, createdBy: actor.userId });
        await writeAudit(tx, actor, { action: "coupon.create", targetTable: "coupons", targetId: newId, payload: { code: values.code } });
        return { id: newId };
      }

      const [current] = await tx.select().from(coupons).where(eq(coupons.id, id)).for("update");
      if (!current || current.ownerId !== null) throw new AppError("NOT_FOUND");
      if (current.code !== values.code && (await countOf(tx, and(eq(bookings.couponId, id))))) throw new AppError("COUPON_CODE_LOCKED");
      await tx.update(coupons).set(values).where(eq(coupons.id, id));
      await writeAudit(tx, actor, { action: "coupon.update", targetTable: "coupons", targetId: id, payload: { code: values.code, active: values.active } });
      return { id };
    }),
  );
}
