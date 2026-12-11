import "server-only";
import { alias } from "drizzle-orm/mysql-core";
import { and, desc, eq, inArray, isNull, like, or, sql, type SQL } from "drizzle-orm";
import { requireDb, type Db, type Tx } from "@/lib/db/client";
import { mechanicLedger, mechanics, profiles } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { cityScope, hasPermission, seesFullPhones } from "@/lib/auth/permissions";
import { maskPhone } from "@/lib/auth/phone";
import { cutoffOf, type PayoutTab } from "@/lib/payouts/rules";

/*
 * Payout run reads (P7-T06, 09 §6.5). Staff with `payout.manage`, their cities. What is due for a
 * partner at a cut-off = job entries made before it + every payout / adjustment whenever made.
 *
 *   dueAt                one partner's due (and current balance), inside recordPayout's transaction
 *   listPayoutsDue       the run's list for a tab, with the totals of both directions
 *   listRecentPayouts    the latest payouts with who recorded them
 */

const SETTLEMENT = sql`${mechanicLedger.entryType} IN ('payout', 'adjustment')`;

/** SUM of the entries that count at `cutoff` (MySQL returns a decimal string; null without rows). */
function dueSum(cutoff: Date) {
  return sql<string | null>`SUM(CASE WHEN ${SETTLEMENT} OR ${mechanicLedger.createdAt} < ${cutoff} THEN ${mechanicLedger.amountPaise} ELSE 0 END)`;
}
const balanceSum = sql<string | null>`SUM(${mechanicLedger.amountPaise})`;
const paise = (value: string | number | null | undefined) => (value === null || value === undefined ? 0 : Number(value));

function requirePayouts(actor: Actor) {
  if (!hasPermission(actor, "payout.manage")) throw new AppError("FORBIDDEN");
}

/** Partners in the staff member's cities (a partner without a city is in every scope). */
function inScope(actor: Actor): SQL | undefined {
  const scope = cityScope(actor);
  return scope ? or(isNull(mechanics.baseCity), inArray(mechanics.baseCity, scope)) : undefined;
}

export async function dueAt(tx: Tx | Db, mechanicId: string, until: string): Promise<{ duePaise: number; balancePaise: number }> {
  const [row] = await tx
    .select({ due: dueSum(cutoffOf(until)), balance: balanceSum })
    .from(mechanicLedger)
    .where(eq(mechanicLedger.mechanicId, mechanicId));
  return { duePaise: paise(row?.due), balancePaise: paise(row?.balance) };
}

export type PayoutDueRow = {
  mechanicId: string;
  name: string | null;
  phone: string;
  city: string | null;
  upiId: string | null;
  bankAccountName: string | null;
  bankLast4: string | null;
  bankIfsc: string | null;
  /** > 0 GharCare pays the partner; < 0 the partner pays GharCare. */
  duePaise: number;
  balancePaise: number;
};

export type PayoutsDue = {
  until: string;
  rows: PayoutDueRow[];
  toPay: { partners: number; paise: number };
  toCollect: { partners: number; paise: number };
};

const escapeLike = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

function search(q: string | undefined): SQL | undefined {
  const text = q?.trim() ?? "";
  const digits = text.replace(/[\s+-]/g, "");
  if (/^\d{4,}$/.test(digits)) return like(profiles.phone, `%${digits.slice(-10)}%`);
  return text.length >= 2 ? like(profiles.fullName, `%${escapeLike(text)}%`) : undefined;
}

export async function listPayoutsDue(
  actor: Actor,
  { until, tab, q }: { until: string; tab: PayoutTab; q?: string },
): Promise<PayoutsDue> {
  requirePayouts(actor);
  const due = dueSum(cutoffOf(until));
  const all = await requireDb()
    .select({
      mechanicId: mechanics.id,
      name: profiles.fullName,
      phone: profiles.phone,
      city: mechanics.baseCity,
      upiId: mechanics.upiId,
      bankAccountName: mechanics.bankAccountName,
      bankLast4: mechanics.bankAccountNumberLast4,
      bankIfsc: mechanics.bankIfsc,
      due,
      balance: balanceSum,
    })
    .from(mechanicLedger)
    .innerJoin(mechanics, eq(mechanics.id, mechanicLedger.mechanicId))
    .innerJoin(profiles, eq(profiles.id, mechanics.id))
    .where(and(eq(mechanics.employmentType, "partner"), inScope(actor), search(q)))
    .groupBy(mechanics.id, profiles.fullName, profiles.phone)
    .having(sql`${due} <> 0`)
    .orderBy(sql`ABS(${due}) DESC`, mechanics.id);

  const showPhone = seesFullPhones(actor) ? (p: string) => p : maskPhone;
  const rows: PayoutDueRow[] = all.map(({ due: d, balance, phone, ...r }) => ({ ...r, phone: showPhone(phone), duePaise: paise(d), balancePaise: paise(balance) }));
  const pay = rows.filter((r) => r.duePaise > 0);
  const collect = rows.filter((r) => r.duePaise < 0);
  return {
    until,
    rows: tab === "pay" ? pay : tab === "collect" ? collect : rows,
    toPay: { partners: pay.length, paise: pay.reduce((s, r) => s + r.duePaise, 0) },
    toCollect: { partners: collect.length, paise: -collect.reduce((s, r) => s + r.duePaise, 0) },
  };
}

export type RecentPayout = {
  id: string;
  mechanicId: string;
  name: string | null;
  amountPaise: number;
  reference: string | null;
  note: string | null;
  createdAt: Date;
  byName: string | null;
};

export async function listRecentPayouts(actor: Actor, { limit = 50 }: { limit?: number } = {}): Promise<RecentPayout[]> {
  requirePayouts(actor);
  const by = alias(profiles, "by");
  return requireDb()
    .select({
      id: mechanicLedger.id,
      mechanicId: mechanicLedger.mechanicId,
      name: profiles.fullName,
      amountPaise: mechanicLedger.amountPaise,
      reference: mechanicLedger.reference,
      note: mechanicLedger.note,
      createdAt: mechanicLedger.createdAt,
      byName: by.fullName,
    })
    .from(mechanicLedger)
    .innerJoin(mechanics, eq(mechanics.id, mechanicLedger.mechanicId))
    .innerJoin(profiles, eq(profiles.id, mechanics.id))
    .leftJoin(by, eq(by.id, mechanicLedger.createdBy))
    .where(and(eq(mechanicLedger.entryType, "payout"), inScope(actor)))
    .orderBy(desc(mechanicLedger.createdAt), desc(mechanicLedger.id))
    .limit(Math.min(Math.max(1, limit), 200));
}
