import "server-only";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { bookings, coupons } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";

/** The customer's referral reward coupons (P9-T02, 06 §17.2), newest first, with whether a booking used them. */
export async function listOwnRewards(actor: Actor) {
  if (actor.role !== "customer") throw new AppError("FORBIDDEN");
  const rows = await requireDb()
    .select({ id: coupons.id, code: coupons.code, value: coupons.value, validUntil: coupons.validUntil })
    .from(coupons)
    .where(eq(coupons.ownerId, actor.userId))
    .orderBy(desc(coupons.createdAt));
  if (rows.length === 0) return [];
  const used = await requireDb()
    .select({ id: bookings.couponId })
    .from(bookings)
    .where(and(inArray(bookings.couponId, rows.map((r) => r.id)), ne(bookings.status, "cancelled")));
  const usedIds = new Set(used.map((u) => u.id));
  return rows.map((r) => ({ ...r, used: usedIds.has(r.id) }));
}

export type OwnReward = Awaited<ReturnType<typeof listOwnRewards>>[number];
