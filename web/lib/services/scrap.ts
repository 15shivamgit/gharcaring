import "server-only";
import { and, eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { bookings, scrapOffers, serviceCategories } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { gramsToKg, priceScrap, totalGrams } from "@/lib/scrap/rules";
import { respondScrapOfferInput, scrapPaidInput, submitScrapOfferInput, type SubmitScrapOfferInput } from "@/lib/validation/scrap";
import { countCompleted, lockJob, move, parse, requireKind, requireRole, type JobStep } from "./jobs";
import { postScrapMargin } from "./ledger";

/*
 * Scrap (kabadi) pickup (P8-T18, 06 §16): the partner weighs the scrap and pays the customer at
 * the published buying rates; GharCare charges the partner its margin per kg / piece. Same
 * statuses as a repair, same locking (booking → offer) and the same answers (FORBIDDEN,
 * NOT_FOUND, INVALID_TRANSITION; NOT_ALLOWED on a repair booking).
 *
 *   submitScrapOffer   inspecting → estimate_sent   mechanic; amounts from the category's rates
 *   respondScrapOffer  estimate_sent → in_repair (accept) | completed (decline)   customer
 *   payScrapOffer      in_repair → completed        mechanic paid the customer (cash / UPI)
 *
 * Revising goes through reviseEstimate (lib/services/jobs.ts).
 */

type Clock = { now?: Date };

export type SubmittedScrapOffer = JobStep & { offerId: string; totalPaise: number };
export type RespondedScrapOffer = JobStep & { offerId: string };
export type PaidScrapOffer = JobStep & { offerId: string; amountPaise: number; method: "cash" | "upi_direct"; marginPaise: number };

export async function submitScrapOffer(actor: Actor, bookingId: string, input: SubmitScrapOfferInput, { now = new Date() }: Clock = {}): Promise<SubmittedScrapOffer> {
  requireRole(actor, "mechanic");
  const data = parse(submitScrapOfferInput, input, "SCRAP_INVALID");
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const booking = await lockJob(tx, actor, bookingId, "inspecting");
      requireKind(booking, "scrap");
      const [category] = await tx.select({ buyRates: serviceCategories.buyRates }).from(serviceCategories).where(eq(serviceCategories.id, booking.categoryId)).limit(1);
      // The rates come from the category here, never from the phone.
      const priced = priceScrap(category?.buyRates ?? [], data.items);
      if (!priced) throw new AppError("SCRAP_INVALID");

      const offerId = uuidv7();
      await tx.insert(scrapOffers).values({ id: offerId, bookingId, ...priced, status: "pending", note: data.note, createdAt: now });
      await move(tx, booking, "estimate_sent", actor, "scrap_offer_sent", {}, { offerId, totalPaise: priced.totalPaise });
      return { id: bookingId, status: "estimate_sent" as const, offerId, totalPaise: priced.totalPaise };
    }),
  );
}

export async function respondScrapOffer(
  actor: Actor,
  offerId: string,
  accept: unknown,
  reason?: string | null,
  { now = new Date() }: Clock = {},
): Promise<RespondedScrapOffer> {
  requireRole(actor, "customer");
  const data = parse(respondScrapOfferInput, { accept, reason });
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [ref] = await tx.select({ bookingId: scrapOffers.bookingId }).from(scrapOffers).where(eq(scrapOffers.id, offerId)).limit(1);
      if (!ref) throw new AppError("NOT_FOUND");
      // Booking first, then the offer (the mechanic's lock order).
      const [booking] = await tx.select().from(bookings).where(eq(bookings.id, ref.bookingId)).for("update");
      if (!booking || booking.customerId !== actor.userId) throw new AppError("NOT_FOUND");
      const [offer] = await tx.select().from(scrapOffers).where(eq(scrapOffers.id, offerId)).for("update");
      if (booking.status !== "estimate_sent" || offer?.status !== "pending") throw new AppError("INVALID_TRANSITION");

      await tx
        .update(scrapOffers)
        .set({ status: data.accept ? "accepted" : "declined", respondedAt: now })
        .where(eq(scrapOffers.id, offerId));
      if (data.accept) {
        await move(tx, booking, "in_repair", actor, "scrap_offer_accepted", {}, { offerId, totalPaise: offer.totalPaise });
        return { id: booking.id, status: "in_repair" as const, offerId };
      }
      // Declined: the partner leaves the scrap; nothing is paid or charged.
      await move(tx, booking, "completed", actor, "scrap_offer_declined", { completedAt: now }, { offerId, totalPaise: offer.totalPaise, reason: data.reason });
      if (booking.mechanicId) await countCompleted(tx, booking.mechanicId);
      return { id: booking.id, status: "completed" as const, offerId };
    }),
  );
}

export async function payScrapOffer(actor: Actor, bookingId: string, method: unknown, amountPaise: unknown, { now = new Date() }: Clock = {}): Promise<PaidScrapOffer> {
  requireRole(actor, "mechanic");
  const pay = parse(scrapPaidInput, { method, amountPaise });
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const booking = await lockJob(tx, actor, bookingId, "in_repair");
      requireKind(booking, "scrap");
      // At most one accepted offer: a booking leaves `estimate_sent` once it is accepted.
      const [accepted] = await tx
        .select()
        .from(scrapOffers)
        .where(and(eq(scrapOffers.bookingId, bookingId), eq(scrapOffers.status, "accepted")))
        .for("update");
      if (!accepted) throw new AppError("NOT_FOUND", "accepted offer");
      if (pay.amountPaise !== accepted.totalPaise) throw new AppError("PAYMENT_MISMATCH", `due ${accepted.totalPaise}, got ${pay.amountPaise}`);

      await tx.update(scrapOffers).set({ paidMethod: pay.method, paidAt: now }).where(eq(scrapOffers.id, accepted.id));
      await move(tx, booking, "completed", actor, "scrap_paid", { completedAt: now }, { offerId: accepted.id, totalPaise: accepted.totalPaise, method: pay.method });
      const grams = totalGrams(accepted.items);
      await postScrapMargin(tx, booking, accepted.marginPaise, grams > 0 ? `on ${gramsToKg(grams)} kg` : "on pieces", now);
      await countCompleted(tx, actor.userId);
      return { id: bookingId, status: "completed" as const, offerId: accepted.id, amountPaise: accepted.totalPaise, method: pay.method, marginPaise: accepted.marginPaise };
    }),
  );
}
