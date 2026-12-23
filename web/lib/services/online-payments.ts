import "server-only";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { bookingEvents, bookings, payments, profiles, type Booking, type Payment } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { getPaymentsProvider, type PaymentsProvider } from "@/lib/payments/provider";
import { MAX_ORDER_PAISE, MIN_ORDER_PAISE } from "@/lib/payments/razorpay";
import { getSetting } from "@/lib/data/settings";
import { feePayableOnline } from "@/lib/bookings/state";
import { notifyBookingEvent } from "./notify";
import { postJobLedger } from "./ledger";
import { rewardReferral } from "./referrals";
import { issueInvoice } from "./invoices";

/*
 * Pay online (P7-T02; 05 §6.2, 06 §2, 02 §6.5). The customer pays a completed, unpaid booking
 * — or a cancelled booking's late-cancel fee while it isn't carried to the next booking (P7-T08,
 * 06 §7) — through Razorpay Checkout:
 *
 *   startOnlinePayment    the amount is `total_due_paise` read here — the browser sends only the
 *                         booking id. Reuses a fresh `created` order of the same amount, else
 *                         creates one (API call outside any lock), then re-checks the booking
 *                         under its row lock and saves the `payments` row (`created`).
 *   confirmOnlinePayment  checks Checkout's signature (key secret), finds the order among this
 *                         booking's rows, marks it `captured` and the booking `paid` in one
 *                         transaction. The webhook (P7-T03) confirms the same row later.
 *
 * Errors: FORBIDDEN (not a customer), NOT_FOUND (not their booking), PAYMENTS_OFF (no keys),
 * INVALID_TRANSITION (not completed), ALREADY_PAID, VALIDATION, PAYMENT_PROVIDER_ERROR (order not
 * created), PAYMENT_INVALID (signature or order doesn't match).
 */

/** A `created` order is opened again for this long (a second tap or a retry pays the same order). */
export const ORDER_REUSE_MS = 12 * 60 * 60 * 1000;

type Deps = { provider?: PaymentsProvider | null; now?: Date };

export type CheckoutStart = {
  keyId: string;
  orderId: string;
  amountPaise: number;
  currency: "INR";
  bookingCode: string;
  /** Prefill for Checkout: the customer's name (may be empty) and phone (E.164). */
  name: string;
  phone: string;
};

export type ConfirmedPayment = {
  /** The booking is paid now (false: it was paid another way meanwhile — staff refund one). */
  paid: boolean;
  /** The same payment was confirmed before; nothing changed. */
  repeat: boolean;
};

const checkoutInput = z.object({
  orderId: z.string().regex(/^order_[A-Za-z0-9]{8,32}$/),
  paymentId: z.string().regex(/^pay_[A-Za-z0-9]{8,32}$/),
  signature: z.string().regex(/^[0-9a-fA-F]{64}$/),
});

function requireCustomer(actor: Actor) {
  if (actor.role !== "customer") throw new AppError("FORBIDDEN");
}

function requireProvider(provider: PaymentsProvider | null | undefined): PaymentsProvider {
  if (!provider) throw new AppError("PAYMENTS_OFF");
  return provider;
}

/** What may be paid: this customer's completed booking (or late-cancel fee), unpaid, with an amount Razorpay takes. */
function checkPayable(booking: Booking | undefined, actor: Actor, carryToNext: boolean): Booking {
  if (!booking || booking.customerId !== actor.userId) throw new AppError("NOT_FOUND");
  if (booking.status !== "completed" && !feePayableOnline(booking, carryToNext)) throw new AppError("INVALID_TRANSITION", `status ${booking.status}`);
  if (booking.paymentStatus !== "unpaid") throw new AppError("ALREADY_PAID");
  if (booking.totalDuePaise < MIN_ORDER_PAISE || booking.totalDuePaise > MAX_ORDER_PAISE) throw new AppError("VALIDATION", "amount out of range");
  return booking;
}

export async function startOnlinePayment(actor: Actor, bookingId: string, deps: Deps = {}): Promise<CheckoutStart> {
  requireCustomer(actor);
  const provider = requireProvider("provider" in deps ? deps.provider : getPaymentsProvider());
  const now = deps.now ?? new Date();
  const db = requireDb();

  const carryToNext = await getSetting("late_cancel_fee_next_booking");
  const [row] = await db.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  const booking = checkPayable(row, actor, carryToNext);
  const [me] = await db.select({ name: profiles.fullName, phone: profiles.phone }).from(profiles).where(eq(profiles.id, actor.userId)).limit(1);
  const answer = (orderId: string): CheckoutStart => ({
    keyId: provider.keyId,
    orderId,
    amountPaise: booking.totalDuePaise,
    currency: "INR",
    bookingCode: booking.code,
    name: me?.name ?? "",
    phone: me?.phone ?? "",
  });

  // The newest open order of this booking, when it is for the same amount and still fresh.
  const [open] = await db
    .select({ orderId: payments.razorpayOrderId, amountPaise: payments.amountPaise, createdAt: payments.createdAt })
    .from(payments)
    .where(and(eq(payments.bookingId, booking.id), eq(payments.method, "razorpay"), eq(payments.status, "created")))
    .orderBy(desc(payments.createdAt), desc(payments.id))
    .limit(1);
  if (open?.orderId && open.amountPaise === booking.totalDuePaise && now.getTime() - open.createdAt.getTime() < ORDER_REUSE_MS) {
    return answer(open.orderId);
  }

  const order = await provider.createOrder({ bookingId: booking.id, amountPaise: booking.totalDuePaise, notes: { booking_code: booking.code } });
  if (!order.ok) {
    console.warn("[payments] order not created", booking.code, order.error);
    throw new AppError("PAYMENT_PROVIDER_ERROR", order.error);
  }

  return withTxRetry(() =>
    db.transaction(async (tx) => {
      // The booking may have changed during the API call (cash recorded, total adjusted by staff).
      const [locked] = await tx.select().from(bookings).where(eq(bookings.id, booking.id)).for("update");
      const fresh = checkPayable(locked, actor, carryToNext);
      if (fresh.totalDuePaise !== order.value.amountPaise) throw new AppError("PAYMENT_MISMATCH", "total changed");
      await tx.insert(payments).values({
        id: uuidv7(),
        bookingId: fresh.id,
        amountPaise: order.value.amountPaise,
        method: "razorpay",
        status: "created",
        paidTo: "company",
        razorpayOrderId: order.value.orderId,
        createdAt: now,
      });
      return answer(order.value.orderId);
    }),
  );
}

/** Who settled the payment: the customer's Checkout result, or Razorpay's webhook (P7-T03). */
export type Settler = { type: "customer"; id: string } | { type: "system"; id: null };

/** Staff-only `flagged` event + the booking flag, once (06 §2: staff review it). */
export async function flagBooking(tx: Tx, booking: Booking, by: Settler, name: string, detail: Record<string, unknown>) {
  if (!booking.flags.includes(name)) {
    await tx
      .update(bookings)
      .set({ flags: [...booking.flags, name] })
      .where(eq(bookings.id, booking.id));
  }
  await tx.insert(bookingEvents).values({ bookingId: booking.id, actorType: by.type, actorId: by.id, event: "flagged", payload: { flag: name, ...detail } });
}

/**
 * An online payment arrived for `row` (`created` or `failed`; the booking is locked): the row
 * becomes `captured`; an unpaid booking owing the same amount becomes `paid` and the technician
 * is told, the partner's ledger entries are written (P7-T04) and the invoice issued (P7-T07); otherwise the booking is flagged
 * for staff (`double_payment` / `payment_mismatch`) and the ledger is untouched.
 */
export async function settleCaptured(
  tx: Tx,
  booking: Booking,
  row: Payment,
  by: Settler,
  razorpayPaymentId: string,
  now: Date,
  raw: Record<string, unknown>,
): Promise<{ paid: boolean }> {
  await tx
    .update(payments)
    .set({ status: "captured", razorpayPaymentId, capturedAt: now, raw })
    .where(eq(payments.id, row.id));
  const detail = { paymentId: row.id, amountPaise: row.amountPaise };
  // Already paid another way — or its late-cancel fee was carried to the next booking meanwhile (P7-T08).
  if (booking.paymentStatus !== "unpaid" || booking.feeCarriedTo) {
    await flagBooking(tx, booking, by, "double_payment", detail);
    return { paid: false };
  }
  if (row.amountPaise !== booking.totalDuePaise) {
    await flagBooking(tx, booking, by, "payment_mismatch", { ...detail, totalDuePaise: booking.totalDuePaise });
    return { paid: false };
  }
  await tx.update(bookings).set({ paymentStatus: "paid" }).where(eq(bookings.id, booking.id));
  await postJobLedger(tx, booking, { id: row.id, amountPaise: row.amountPaise, paidTo: "company" }, now);
  await rewardReferral(tx, booking, now);
  await issueInvoice(tx, booking, { id: row.id, amountPaise: row.amountPaise, method: "razorpay", paidTo: "company", paidAt: now }, now);
  const payload = { paymentId: row.id, method: "razorpay", amountPaise: row.amountPaise, paidTo: "company" };
  await tx.insert(bookingEvents).values({ bookingId: booking.id, actorType: by.type, actorId: by.id, event: "payment_recorded", payload });
  // A cancelled booking's late-cancel fee (P7-T08): nothing for the technician to act on.
  if (booking.status !== "cancelled") await notifyBookingEvent(tx, { bookingId: booking.id, event: "payment_recorded", actor: by.type, payload });
  return { paid: true };
}

export async function confirmOnlinePayment(actor: Actor, bookingId: string, input: unknown, deps: Deps = {}): Promise<ConfirmedPayment> {
  requireCustomer(actor);
  const provider = requireProvider("provider" in deps ? deps.provider : getPaymentsProvider());
  const now = deps.now ?? new Date();
  const parsed = checkoutInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", "checkout result");
  const result = parsed.data;
  if (!provider.verifyPayment(result)) {
    console.warn("[payments] signature check failed", bookingId);
    throw new AppError("PAYMENT_INVALID", "signature");
  }

  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [booking] = await tx.select().from(bookings).where(eq(bookings.id, bookingId)).for("update");
      if (!booking || booking.customerId !== actor.userId) throw new AppError("NOT_FOUND");
      const [row] = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.bookingId, booking.id), eq(payments.method, "razorpay"), eq(payments.razorpayOrderId, result.orderId)))
        .limit(1)
        .for("update");
      // An order of another booking (or none of ours): the signature is real but not for this bill.
      if (!row) throw new AppError("PAYMENT_INVALID", "order not on this booking");
      // `failed`: an earlier try on this order failed (webhook, P7-T03); a later one succeeded.
      if (row.status !== "created" && row.status !== "failed") {
        if (row.razorpayPaymentId === result.paymentId) return { paid: booking.paymentStatus === "paid", repeat: true };
        throw new AppError("PAYMENT_INVALID", `order already ${row.status}`);
      }
      const [used] = await tx.select({ id: payments.id }).from(payments).where(eq(payments.razorpayPaymentId, result.paymentId)).limit(1);
      if (used) throw new AppError("PAYMENT_INVALID", "payment id used");

      const { paid } = await settleCaptured(tx, booking, row, { type: "customer", id: actor.userId }, result.paymentId, now, { source: "checkout" });
      return { paid, repeat: false };
    }),
  );
}
