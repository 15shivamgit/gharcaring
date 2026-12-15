import "server-only";
import { and, eq, notInArray, sql } from "drizzle-orm";
import { requireDb, type Db, type Tx } from "@/lib/db/client";
import { bookings, mechanicLedger } from "@/lib/db/schema";
import type { Actor } from "@/lib/auth/actor";
import { AppError } from "@/lib/errors";

/*
 * What the "Delete my account" screen needs (P8-T02, guides/05 §5.1): whether something blocks
 * deleting now. The service checks the same rule again in its transaction.
 */

export type DeletionBlock = { reason: "ACTIVE_BOOKING"; bookingId: string } | { reason: "BALANCE_OPEN"; balancePaise: number };

const DONE: ("completed" | "cancelled")[] = ["completed", "cancelled"];

/**
 * Why `userId` can't delete their account right now, or null. Customers: a booking of theirs
 * that isn't finished. Partners: a job assigned to them that isn't finished, or a ledger balance
 * that isn't 0 (money owed either way).
 */
export async function findDeletionBlock(q: Db | Tx, userId: string, role: "customer" | "mechanic"): Promise<DeletionBlock | null> {
  const owner = role === "customer" ? bookings.customerId : bookings.mechanicId;
  const [open] = await q
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(owner, userId), notInArray(bookings.status, DONE)))
    .orderBy(bookings.createdAt)
    .limit(1);
  if (open) return { reason: "ACTIVE_BOOKING", bookingId: open.id };
  if (role === "mechanic") {
    const [row] = await q
      .select({ balance: sql<string | null>`SUM(${mechanicLedger.amountPaise})` })
      .from(mechanicLedger)
      .where(eq(mechanicLedger.mechanicId, userId));
    const balance = Number(row?.balance ?? 0);
    if (balance !== 0) return { reason: "BALANCE_OPEN", balancePaise: balance };
  }
  return null;
}

/** The signed-in customer's or partner's own deletion state, for the delete screen. */
export async function getOwnDeletionBlock(actor: Actor): Promise<DeletionBlock | null> {
  if (actor.role !== "customer" && actor.role !== "mechanic") throw new AppError("NOT_ALLOWED");
  return findDeletionBlock(requireDb(), actor.userId, actor.role);
}

