import "server-only";
import { and, count, eq, gte } from "drizzle-orm";
import type { Db, Tx } from "@/lib/db/client";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { appSettings, coupons, profiles, referrals, type Booking } from "@/lib/db/schema";
import type { ReferralStatus } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { resolveSetting, type SettingKey, type SettingValue } from "@/lib/settings/registry";
import { todayIST } from "@/lib/utils/dates";
import { addDays, istInstant } from "@/lib/bookings/slots";
import { billOf, randomCode } from "@/lib/coupons/rules";

/*
 * Refer a friend (P9-T02, 06 §17.2, ADR-040). A customer's `REF…` code is made the first time they
 * open /app/refer. The new customer's discount is applied by lib/services/coupons.ts; when that
 * booking is paid, `rewardReferral` gives the friend a one-use `RW…` coupon — up to a monthly cap.
 */

/** A setting read inside a transaction (the cached reader isn't transactional). */
export async function settingIn<K extends SettingKey>(db: Db | Tx, key: K): Promise<SettingValue<K>> {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, key)).limit(1);
  return resolveSetting(key, row?.value);
}

/** The customer's referral code, made on first use. A clash on the unique code just tries again. */
export async function ensureReferralCode(actor: Actor, { code = () => randomCode("REF", 6) } = {}): Promise<string> {
  if (actor.role !== "customer") throw new AppError("FORBIDDEN");
  return withTxRetry(async () => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await requireDb().transaction(async (tx) => {
          const [me] = await tx.select({ referralCode: profiles.referralCode }).from(profiles).where(eq(profiles.id, actor.userId)).for("update");
          if (!me) throw new AppError("NOT_FOUND");
          if (me.referralCode) return me.referralCode;
          const fresh = code();
          await tx.update(profiles).set({ referralCode: fresh }).where(eq(profiles.id, actor.userId));
          return fresh;
        });
      } catch (error) {
        if (attempt < 4 && isDuplicate(error)) continue;
        throw error;
      }
    }
  });
}

function isDuplicate(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "ER_DUP_ENTRY" || e?.cause?.code === "ER_DUP_ENTRY";
}

/** The first instant of this IST calendar month. */
export function monthStartIST(now: Date): Date {
  return istInstant(`${todayIST(now).slice(0, 8)}01`, 0);
}

/**
 * In the transaction that makes a booking paid (06 §17.2): the friend who referred this customer
 * gets a reward coupon, or `capped` past the monthly cap. Nothing for a booking without a pending
 * referral or with a ₹0 bill. Returns the referral's new status, or null.
 */
export async function rewardReferral(tx: Tx, booking: Booking, now: Date, { code = () => randomCode("RW", 8) } = {}): Promise<ReferralStatus | null> {
  if (booking.status === "cancelled" || billOf(booking) <= 0) return null;
  const [row] = await tx
    .select()
    .from(referrals)
    .where(and(eq(referrals.bookingId, booking.id), eq(referrals.status, "pending")))
    .for("update");
  if (!row) return null;
  // One referrer at a time, so two rewards in the same month can't both slip under the cap.
  await tx.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, row.referrerId)).for("update");

  const [cap, reward, days] = [
    await settingIn(tx, "referral_monthly_cap"),
    await settingIn(tx, "referral_reward_paise"),
    await settingIn(tx, "referral_reward_valid_days"),
  ];
  const [month] = await tx
    .select({ n: count() })
    .from(referrals)
    .where(and(eq(referrals.referrerId, row.referrerId), eq(referrals.status, "rewarded"), gte(referrals.rewardedAt, monthStartIST(now))));
  if ((month?.n ?? 0) >= cap) {
    await tx.update(referrals).set({ status: "capped", rewardedAt: now }).where(eq(referrals.id, row.id));
    return "capped";
  }

  let rewardCouponId: string | null = null;
  if (reward > 0) {
    rewardCouponId = uuidv7();
    const today = todayIST(now);
    await tx.insert(coupons).values({
      id: rewardCouponId,
      code: code(),
      kind: "flat",
      value: reward,
      categoryIds: [],
      validFrom: today,
      validUntil: addDays(today, days - 1),
      maxUses: 1,
      ownerId: row.referrerId,
      note: "Referral reward",
    });
  }
  await tx.update(referrals).set({ status: "rewarded", rewardCouponId, rewardedAt: now }).where(eq(referrals.id, row.id));
  return "rewarded";
}
