import "server-only";
import { and, count, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql, sum, type SQL } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { bookings, mechanicLedger, mechanics, payments, serviceCategories } from "@/lib/db/schema";
import type { LedgerEntryType } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { cityScope, hasPermission } from "@/lib/auth/permissions";
import {
  earliestNeeded,
  jobsFromEntries,
  jobsInPeriod,
  lastDays,
  totalsOf,
  EARNINGS_PERIODS,
  type DayBar,
  type EarningsJob,
  type EarningsPeriod,
  type PeriodTotals,
} from "@/lib/partner/earnings";

/*
 * Partner ledger reads (P7-T04, 03-data-model §mechanic_ledger). Balance = SUM(amount_paise):
 * > 0 GharCare owes the technician ("GharCare owes you ₹X"), < 0 the technician owes GharCare.
 * `until` (exclusive) gives the balance at a cut-off, e.g. a payout period's end (P7-T06).
 *
 *   getMyLedger                 the signed-in partner: balance + latest entries
 *   getMyEarnings               the signed-in partner's earnings screen (P7-T05, 08 §1.4.1)
 *   getLedgerBalancesForAdmin   staff with `payout.manage`, their cities: every partner with entries
 */

export type LedgerLine = {
  id: string;
  entryType: LedgerEntryType;
  amountPaise: number;
  bookingId: string | null;
  bookingCode: string | null;
  note: string | null;
  createdAt: Date;
};

export type MyLedger = { balancePaise: number; entries: LedgerLine[] };
export type MechanicBalance = { mechanicId: string; balancePaise: number };

/** MySQL returns SUM() as a decimal string; null when there are no rows. */
const balance = sql<string | null>`SUM(${mechanicLedger.amountPaise})`;

function toPaise(value: string | number | null | undefined): number {
  return value === null || value === undefined ? 0 : Number(value);
}

function before(until: Date | undefined): SQL | undefined {
  return until ? lt(mechanicLedger.createdAt, until) : undefined;
}

/** Only a partner technician has a ledger; salaried in-house technicians don't (ADR-028). */
async function requirePartner(actor: Actor) {
  if (actor.role !== "mechanic") throw new AppError("FORBIDDEN");
  const [me] = await requireDb().select({ employmentType: mechanics.employmentType }).from(mechanics).where(eq(mechanics.id, actor.userId)).limit(1);
  if (!me) throw new AppError("NOT_FOUND");
  if (me.employmentType !== "partner") throw new AppError("NOT_ALLOWED", "in-house");
}

export async function getMyLedger(actor: Actor, { limit = 50, until }: { limit?: number; until?: Date } = {}): Promise<MyLedger> {
  await requirePartner(actor);
  const db = requireDb();

  const mine = and(eq(mechanicLedger.mechanicId, actor.userId), before(until));
  const [[total], entries] = await Promise.all([
    db.select({ balance }).from(mechanicLedger).where(mine),
    db
      .select({
        id: mechanicLedger.id,
        entryType: mechanicLedger.entryType,
        amountPaise: mechanicLedger.amountPaise,
        bookingId: mechanicLedger.bookingId,
        bookingCode: bookings.code,
        note: mechanicLedger.note,
        createdAt: mechanicLedger.createdAt,
      })
      .from(mechanicLedger)
      .leftJoin(bookings, eq(bookings.id, mechanicLedger.bookingId))
      .where(mine)
      .orderBy(desc(mechanicLedger.createdAt), desc(mechanicLedger.id))
      .limit(Math.min(Math.max(1, limit), 200)),
  ]);
  return { balancePaise: toPaise(total?.balance), entries };
}

export async function getLedgerBalancesForAdmin(actor: Actor, { until }: { until?: Date } = {}): Promise<MechanicBalance[]> {
  if (!hasPermission(actor, "payout.manage")) throw new AppError("FORBIDDEN");
  const scope = cityScope(actor);
  const rows = await requireDb()
    .select({ mechanicId: mechanicLedger.mechanicId, balance })
    .from(mechanicLedger)
    .innerJoin(mechanics, eq(mechanics.id, mechanicLedger.mechanicId))
    .where(and(before(until), scope ? or(isNull(mechanics.baseCity), inArray(mechanics.baseCity, scope)) : undefined))
    .groupBy(mechanicLedger.mechanicId)
    .orderBy(mechanicLedger.mechanicId);
  return rows.map((r) => ({ mechanicId: r.mechanicId, balancePaise: toPaise(r.balance) }));
}

export type MyEarnings = {
  balancePaise: number;
  period: EarningsPeriod;
  totals: Record<EarningsPeriod, PeriodTotals>;
  /** The period's jobs, newest first (at most JOBS_SHOWN). */
  jobs: EarningsJob[];
  days: DayBar[];
  /** Completed jobs whose money hasn't come in yet (no ledger entries until it does). */
  unpaid: { jobs: number; amountPaise: number };
  /** Payouts and adjustments, newest first (P7-T06 writes them). */
  settlements: LedgerLine[];
};

const JOBS_SHOWN = 100;
const SETTLEMENTS_SHOWN = 20;

export async function getMyEarnings(actor: Actor, { period, now = new Date() }: { period: EarningsPeriod; now?: Date }): Promise<MyEarnings> {
  await requirePartner(actor);
  const db = requireDb();
  const mine = eq(mechanicLedger.mechanicId, actor.userId);
  const [[total], entries, [unpaid], settlements] = await Promise.all([
    db.select({ balance }).from(mechanicLedger).where(mine),
    db
      .select({
        paymentId: mechanicLedger.paymentId,
        entryType: mechanicLedger.entryType,
        amountPaise: mechanicLedger.amountPaise,
        createdAt: mechanicLedger.createdAt,
        bookingId: bookings.id,
        bookingCode: bookings.code,
        method: payments.method,
        paidTo: payments.paidTo,
        category: { nameEn: serviceCategories.nameEn, nameHi: serviceCategories.nameHi, icon: serviceCategories.icon },
      })
      .from(mechanicLedger)
      .innerJoin(payments, eq(payments.id, mechanicLedger.paymentId))
      .innerJoin(bookings, eq(bookings.id, payments.bookingId))
      .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
      .where(
        and(
          mine,
          isNotNull(mechanicLedger.paymentId),
          inArray(mechanicLedger.entryType, ["job_earning", "commission", "discount_credit"]),
          gte(mechanicLedger.createdAt, earliestNeeded(now)),
        ),
      ),
    db
      .select({ jobs: count(), amount: sum(bookings.totalDuePaise) })
      .from(bookings)
      .where(and(eq(bookings.mechanicId, actor.userId), eq(bookings.status, "completed"), eq(bookings.paymentStatus, "unpaid"), sql`${bookings.totalDuePaise} > 0`)),
    db
      .select({
        id: mechanicLedger.id,
        entryType: mechanicLedger.entryType,
        amountPaise: mechanicLedger.amountPaise,
        bookingId: mechanicLedger.bookingId,
        bookingCode: bookings.code,
        note: mechanicLedger.note,
        createdAt: mechanicLedger.createdAt,
      })
      .from(mechanicLedger)
      .leftJoin(bookings, eq(bookings.id, mechanicLedger.bookingId))
      // P8-T18: GharCare's margin on a scrap pickup is listed with the settlements (it isn't a paid job).
      .where(and(mine, inArray(mechanicLedger.entryType, ["payout", "adjustment", "scrap_margin"])))
      .orderBy(desc(mechanicLedger.createdAt), desc(mechanicLedger.id))
      .limit(SETTLEMENTS_SHOWN),
  ]);

  const jobs = jobsFromEntries(entries.map((e) => ({ ...e, paymentId: e.paymentId!, entryType: e.entryType as "job_earning" | "commission" | "discount_credit" })));
  const totals = Object.fromEntries(EARNINGS_PERIODS.map((p) => [p, totalsOf(jobsInPeriod(jobs, p, now))])) as Record<EarningsPeriod, PeriodTotals>;
  return {
    balancePaise: toPaise(total?.balance),
    period,
    totals,
    jobs: jobsInPeriod(jobs, period, now).slice(0, JOBS_SHOWN),
    days: lastDays(jobs, now),
    unpaid: { jobs: unpaid?.jobs ?? 0, amountPaise: toPaise(unpaid?.amount) },
    settlements,
  };
}
