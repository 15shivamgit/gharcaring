import type { PaymentMethod, PaymentPayee } from "@/lib/db/schema/enums";
import { addDays, istInstant } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";

/*
 * The partner's earnings screen maths (P7-T05, 08 §1.4.1). Pure: the ledger rows come from
 * lib/data/ledger.ts. A job is one payment's `job_earning` (+ amount), `discount_credit` (+ a coupon's
 * discount, which GharCare pays — P9-T01), `plan_visit` (+ a plan visit's technician pay, which
 * GharCare pays — P9-T09) and `commission` (−) entries; the partner's share is
 * amount + discount + plan pay − commission whoever holds the money. Days, weeks (Mon–Sun) and
 * months are India time.
 */

export const EARNINGS_PERIODS = ["today", "week", "month"] as const;
export type EarningsPeriod = (typeof EARNINGS_PERIODS)[number];
export const CHART_DAYS = 7;

export function parsePeriod(value: unknown): EarningsPeriod {
  return EARNINGS_PERIODS.find((p) => p === value) ?? "today";
}

/** IST calendar dates where each period starts: today, its Monday, the 1st of its month. */
export function periodStartDates(now: Date): Record<EarningsPeriod, string> {
  const today = todayIST(now);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return { today, week: addDays(today, -((weekday + 6) % 7)), month: `${today.slice(0, 8)}01` };
}

/** The earliest instant the screen needs: the start of the month, the week or the 7-day chart. */
export function earliestNeeded(now: Date): Date {
  const starts = periodStartDates(now);
  const first = [starts.month, starts.week, addDays(starts.today, -(CHART_DAYS - 1))].sort()[0]!;
  return istInstant(first, 0);
}

export const JOB_ENTRY_TYPES = ["job_earning", "commission", "discount_credit", "plan_visit"] as const;
export type JobEntryType = (typeof JOB_ENTRY_TYPES)[number];

/** One ledger entry of a job, with what the screen shows about its payment and booking. */
export type JobEntryRow = {
  paymentId: string;
  entryType: JobEntryType;
  amountPaise: number;
  createdAt: Date;
  bookingId: string;
  bookingCode: string;
  method: PaymentMethod;
  paidTo: PaymentPayee;
  category: { nameEn: string; nameHi: string; icon: string };
};

export type EarningsJob = {
  paymentId: string;
  bookingId: string;
  bookingCode: string;
  category: JobEntryRow["category"];
  paidAt: Date;
  /** What the customer paid. */
  amountPaise: number;
  /** A coupon's discount, paid to the partner by GharCare (0 without one). */
  discountPaise: number;
  /** A plan visit's technician pay, paid by GharCare (0 for other jobs). */
  planPaise: number;
  commissionPaise: number;
  sharePaise: number;
  method: PaymentMethod;
  paidTo: PaymentPayee;
};

/**
 * Entries → one job per payment, newest first. A payment with only a commission entry is skipped;
 * one fully paid by a coupon (no `job_earning`, a `discount_credit`) or a plan visit with nothing to
 * repair (only `plan_visit`) is a job paid ₹0.
 */
export function jobsFromEntries(rows: readonly JobEntryRow[]): EarningsJob[] {
  const byPayment = new Map<string, { row?: JobEntryRow; amount: number; discount: number; plan: number; commission: number }>();
  for (const row of rows) {
    const job = byPayment.get(row.paymentId) ?? { amount: 0, discount: 0, plan: 0, commission: 0 };
    if (row.entryType === "job_earning") {
      job.amount += row.amountPaise;
      job.row = row;
    } else if (row.entryType === "discount_credit") {
      job.discount += row.amountPaise;
      job.row ??= row;
    } else if (row.entryType === "plan_visit") {
      job.plan += row.amountPaise;
      job.row ??= row;
    } else job.commission += -row.amountPaise;
    byPayment.set(row.paymentId, job);
  }
  const jobs: EarningsJob[] = [];
  for (const { row, amount, discount, plan, commission } of byPayment.values()) {
    if (!row) continue;
    jobs.push({
      paymentId: row.paymentId,
      bookingId: row.bookingId,
      bookingCode: row.bookingCode,
      category: row.category,
      paidAt: row.createdAt,
      amountPaise: amount,
      discountPaise: discount,
      planPaise: plan,
      commissionPaise: commission,
      sharePaise: amount + discount + plan - commission,
      method: row.method,
      paidTo: row.paidTo,
    });
  }
  return jobs.sort((a, b) => b.paidAt.getTime() - a.paidAt.getTime() || b.paymentId.localeCompare(a.paymentId));
}

export type PeriodTotals = {
  jobs: number;
  amountPaise: number;
  commissionPaise: number;
  sharePaise: number;
  /** Money the partner kept (cash, UPI to them) and money GharCare received. */
  keptPaise: number;
  companyPaise: number;
};

const EMPTY: PeriodTotals = { jobs: 0, amountPaise: 0, commissionPaise: 0, sharePaise: 0, keptPaise: 0, companyPaise: 0 };

export function totalsOf(jobs: readonly EarningsJob[]): PeriodTotals {
  return jobs.reduce<PeriodTotals>(
    (t, j) => ({
      jobs: t.jobs + 1,
      amountPaise: t.amountPaise + j.amountPaise,
      commissionPaise: t.commissionPaise + j.commissionPaise,
      sharePaise: t.sharePaise + j.sharePaise,
      keptPaise: t.keptPaise + (j.paidTo === "mechanic" ? j.amountPaise : 0),
      companyPaise: t.companyPaise + (j.paidTo === "company" ? j.amountPaise : 0),
    }),
    EMPTY,
  );
}

/** The jobs paid in `period` (up to `now`'s day). */
export function jobsInPeriod(jobs: readonly EarningsJob[], period: EarningsPeriod, now: Date): EarningsJob[] {
  const from = istInstant(periodStartDates(now)[period], 0).getTime();
  return jobs.filter((j) => j.paidAt.getTime() >= from);
}

export type DayBar = { date: string; sharePaise: number };

/** The partner's share per IST day for the last `CHART_DAYS` days, oldest first. */
export function lastDays(jobs: readonly EarningsJob[], now: Date): DayBar[] {
  const today = todayIST(now);
  const bars = Array.from({ length: CHART_DAYS }, (_, i) => ({ date: addDays(today, i - (CHART_DAYS - 1)), sharePaise: 0 }));
  const index = new Map(bars.map((b, i) => [b.date, i]));
  for (const job of jobs) {
    const i = index.get(todayIST(job.paidAt));
    if (i !== undefined) bars[i]!.sharePaise += job.sharePaise;
  }
  return bars;
}

/** A bar's width in percent of the biggest day (≥ 0; all 0 when nothing was earned). */
export function barPercent(value: number, bars: readonly DayBar[]): number {
  const max = Math.max(0, ...bars.map((b) => b.sharePaise));
  return max > 0 && value > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
}

export type MethodKey = "cash" | "upiOwn" | "upiCompany" | "online";

/** How a job was paid, as the earnings list names it. */
export function methodKey(method: PaymentMethod, paidTo: PaymentPayee): MethodKey {
  if (method === "razorpay") return "online";
  if (method === "upi_direct") return paidTo === "company" ? "upiCompany" : "upiOwn";
  return "cash";
}
