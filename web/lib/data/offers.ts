import "server-only";
import { and, eq, gt, sql } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { bookingOffers, bookings, serviceCategories } from "@/lib/db/schema";
import type { TimeSlot } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { todayIST } from "@/lib/utils/dates";
import { planVisitFor, type PlanVisitForMechanic } from "@/lib/data/bookings";

/*
 * The job offer a mechanic sees (P4-T08, 03 §3a): their own live offer only, with just enough to
 * decide — service, area and city, distance, day + slot, inspection fee and time left. Never the
 * customer's name, phone or exact address: those come with the job once they accept.
 */

export type OfferView = {
  id: string;
  bookingId: string;
  category: { slug: string; nameEn: string; nameHi: string; icon: string };
  area: string;
  city: string;
  distanceM: number;
  scheduledDate: string;
  timeSlot: TimeSlot;
  inspectionFeePaise: number;
  /** P9-T09: a plan visit — no visit fee; what GharCare pays a partner for it. */
  plan: PlanVisitForMechanic | null;
  /** Time left, from the server's clock (the phone's clock may be wrong). */
  remainingMs: number;
  /** The whole answer time (offer_timeout_seconds when it was made), for the ring. */
  totalMs: number;
  /** India day on the server, for "Today" / "Tomorrow". */
  today: string;
};

export async function getOpenOfferForMechanic(actor: Actor, { now = new Date() }: { now?: Date } = {}): Promise<OfferView | null> {
  if (actor.role !== "mechanic") throw new AppError("FORBIDDEN");
  const [row] = await requireDb()
    .select({
      id: bookingOffers.id,
      bookingId: bookingOffers.bookingId,
      offeredAt: bookingOffers.offeredAt,
      expiresAt: bookingOffers.expiresAt,
      distanceM: sql<number>`${bookingOffers.distanceM}`, // set while the offer is open
      scheduledDate: bookings.scheduledDate,
      timeSlot: bookings.timeSlot,
      inspectionFeePaise: bookings.inspectionFeePaise,
      customerPlanId: bookings.customerPlanId,
      area: sql<string | null>`JSON_UNQUOTE(JSON_EXTRACT(${bookings.addressSnapshot}, '$.area'))`,
      city: bookings.city,
      category: {
        slug: serviceCategories.slug,
        nameEn: serviceCategories.nameEn,
        nameHi: serviceCategories.nameHi,
        icon: serviceCategories.icon,
      },
    })
    .from(bookingOffers)
    .innerJoin(bookings, eq(bookings.id, bookingOffers.bookingId))
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .where(
      and(
        eq(bookingOffers.mechanicId, actor.userId),
        eq(bookingOffers.status, "offered"),
        gt(bookingOffers.expiresAt, now),
        eq(bookings.status, "pending"),
      ),
    )
    .orderBy(bookingOffers.expiresAt)
    .limit(1);
  if (!row) return null;
  const { offeredAt, expiresAt, area, city, customerPlanId, ...offer } = row;
  return {
    ...offer,
    plan: await planVisitFor(actor.userId, customerPlanId),
    area: area ?? "",
    city: city ?? "",
    remainingMs: expiresAt.getTime() - now.getTime(),
    totalMs: expiresAt.getTime() - offeredAt.getTime(),
    today: todayIST(now),
  };
}
