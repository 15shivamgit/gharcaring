import "server-only";
import { eq } from "drizzle-orm";
import type { Tx } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { appSettings, customerPlans, mechanicLedger, mechanics, type Booking } from "@/lib/db/schema";
import { planReceiptNo } from "@/lib/plans/purchase";
import type { PaymentPayee } from "@/lib/db/schema/enums";
import { resolveSetting } from "@/lib/settings/registry";

/*
 * The partner ledger's job entries (P7-T04, 03-data-model §mechanic_ledger, 06 §8). Called inside
 * the transaction that makes a booking `paid` (the booking row is locked):
 *
 *   job_earning      + paid                                       the amount paid (skipped when 0)
 *   discount_credit  + discount                                   a coupon's discount — GharCare pays it (P9-T01, 06 §17)
 *   commission       − round((paid + discount) × percent / 100)   GharCare's share of the full bill (skipped when 0)
 *   collected        − paid                                       only when the technician kept the money
 *   plan_visit       + technician pay                             a plan visit (P9-T09, 06 §18.3): GharCare pays it, even at ₹0
 *
 * Online / UPI-to-GharCare → balance + earning (GharCare owes it); cash / UPI to the technician →
 * balance − commission (they owe it); a coupon leaves the partner exactly where they'd be without it.
 * In-house technicians (ADR-028) and a 0 bill (paid + discount) write nothing — except a plan
 * visit's pay, which is never part of the commission's base (and never on a cancelled booking).
 * Warranty re-visits (P8-T13) take no commission.
 * Unique (payment_id, entry_type): a payment is posted once.
 */

export type PostedPayment = { id: string; amountPaise: number; paidTo: PaymentPayee };

export function commissionOf(totalPaise: number, percent: number): number {
  return Math.round((totalPaise * percent) / 100);
}

async function commissionPercent(tx: Tx): Promise<number> {
  const [row] = await tx.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, "commission_percent")).limit(1);
  return resolveSetting("commission_percent", row?.value);
}

/** Writes the job's entries; returns how many (0 for in-house, no technician or nothing paid). */
export async function postJobLedger(tx: Tx, booking: Booking, payment: PostedPayment, now: Date): Promise<number> {
  const discount = booking.discountPaise;
  const gross = payment.amountPaise + discount;
  const planPay = await planVisitPay(tx, booking);
  if (!booking.mechanicId || (gross <= 0 && planPay <= 0)) return 0;
  const [mechanic] = await tx.select({ employmentType: mechanics.employmentType }).from(mechanics).where(eq(mechanics.id, booking.mechanicId));
  if (!mechanic || mechanic.employmentType !== "partner") return 0;

  // A warranty re-visit takes no commission (P8-T13, 06 §12): the partner keeps the parts money.
  const percent = booking.isWarrantyRevisit ? 0 : await commissionPercent(tx);
  const commission = commissionOf(gross, percent);
  const base = { mechanicId: booking.mechanicId, bookingId: booking.id, paymentId: payment.id, createdAt: now };
  const rows: (typeof mechanicLedger.$inferInsert)[] = [];
  if (payment.amountPaise > 0) rows.push({ ...base, id: uuidv7(), entryType: "job_earning", amountPaise: payment.amountPaise });
  if (discount > 0) rows.push({ ...base, id: uuidv7(), entryType: "discount_credit", amountPaise: discount, note: booking.coupon?.code ?? null });
  if (planPay > 0) rows.push({ ...base, id: uuidv7(), entryType: "plan_visit", amountPaise: planPay, note: planReceiptNo(booking.customerPlanId!) });
  if (commission > 0) rows.push({ ...base, id: uuidv7(), entryType: "commission", amountPaise: -commission, note: `${percent}%` });
  if (payment.paidTo === "mechanic" && payment.amountPaise > 0) rows.push({ ...base, id: uuidv7(), entryType: "collected", amountPaise: -payment.amountPaise });
  if (rows.length > 0) await tx.insert(mechanicLedger).values(rows);
  return rows.length;
}

/** The plan's technician pay for a plan visit (the purchase's snapshot), 0 otherwise or once cancelled. */
async function planVisitPay(tx: Tx, booking: Booking): Promise<number> {
  if (!booking.customerPlanId || booking.status === "cancelled") return 0;
  const [cp] = await tx.select({ pay: customerPlans.technicianPayPaise }).from(customerPlans).where(eq(customerPlans.id, booking.customerPlanId)).limit(1);
  return cp?.pay ?? 0;
}

/**
 * GharCare's margin on a scrap pickup the partner paid for (P8-T18, 06 §16): one `scrap_margin`
 * entry `−margin` (the partner owes it), booking id, no payment. In-house technicians and a 0
 * margin write nothing. Returns how many entries (0 or 1).
 */
export async function postScrapMargin(tx: Tx, booking: Booking, marginPaise: number, note: string, now: Date): Promise<number> {
  if (!booking.mechanicId || marginPaise <= 0) return 0;
  const [mechanic] = await tx.select({ employmentType: mechanics.employmentType }).from(mechanics).where(eq(mechanics.id, booking.mechanicId));
  if (!mechanic || mechanic.employmentType !== "partner") return 0;
  await tx.insert(mechanicLedger).values({
    id: uuidv7(),
    mechanicId: booking.mechanicId,
    bookingId: booking.id,
    entryType: "scrap_margin",
    amountPaise: -marginPaise,
    note,
    createdAt: now,
  });
  return 1;
}
