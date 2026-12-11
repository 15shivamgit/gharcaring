import "server-only";
import { and, desc, eq, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { bookings, mechanicLedger, mechanics } from "@/lib/db/schema";
import type { LedgerEntryType } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { cityScope, hasPermission } from "@/lib/auth/permissions";

/*
 * Partner ledger reads (P7-T04, 03-data-model §mechanic_ledger). Balance = SUM(amount_paise):
 * > 0 GharCare owes the technician ("GharCare owes you ₹X"), < 0 the technician owes GharCare.
 * `until` (exclusive) gives the balance at a cut-off, e.g. a payout period's end (P7-T06).
 *
 *   getMyLedger                 the signed-in partner: balance + latest entries (P7-T05)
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

export async function getMyLedger(actor: Actor, { limit = 50, until }: { limit?: number; until?: Date } = {}): Promise<MyLedger> {
  if (actor.role !== "mechanic") throw new AppError("FORBIDDEN");
  const db = requireDb();
  const [me] = await db.select({ employmentType: mechanics.employmentType }).from(mechanics).where(eq(mechanics.id, actor.userId)).limit(1);
  if (!me) throw new AppError("NOT_FOUND");
  // Salaried in-house technicians have no ledger (ADR-028).
  if (me.employmentType !== "partner") throw new AppError("NOT_ALLOWED", "in-house");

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
