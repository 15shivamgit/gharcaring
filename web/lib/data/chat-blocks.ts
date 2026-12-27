import "server-only";
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { requireDb, type Db, type Tx } from "@/lib/db/client";
import { bookings, chatBlocks, mechanics, profiles } from "@/lib/db/schema";
import type { ChatSender } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { firstName } from "@/lib/tracking/public";

/*
 * Who blocked whom in the chat (P9-T14, 06 §19.6, ADR-042); written by lib/services/chat-block.ts.
 *
 *   blockBetween         the condition: a block between this customer and technician, by either of them
 *   blockedSides         which of the two blocked the other: any → their chat is closed, no matching
 *   blockedTechnicians   per customer, the technicians kept apart from them (assign list, queue)
 *   madeBy               the condition: the blocks this person made
 *   listOwnChatBlocks    whom the signed-in person blocked, for their profile
 *   chatBlocksForStaff   who blocked whom, for the staff booking page
 *
 * The first four are parts of reads and services that have checked their caller. Nobody but staff and
 * the one who blocked learns of a block.
 */

type Conn = Tx | Db;
type Pair = { customerId: string; mechanicId: string | null };

export const blockBetween = (customerId: string, mechanicId: string | typeof mechanics.id) => and(eq(chatBlocks.customerId, customerId), eq(chatBlocks.mechanicId, mechanicId));

export async function blockedSides(db: Conn, { customerId, mechanicId }: Pair): Promise<ReadonlySet<ChatSender>> {
  if (mechanicId === null) return new Set();
  const rows = await db.select({ by: chatBlocks.blockedBy }).from(chatBlocks).where(blockBetween(customerId, mechanicId));
  return new Set(rows.map((r) => r.by));
}

export async function blockedTechnicians(customerIds: readonly string[]): Promise<ReadonlyMap<string, ReadonlySet<string>>> {
  const apart = new Map<string, Set<string>>();
  if (customerIds.length === 0) return apart;
  const rows = await requireDb()
    .select({ customerId: chatBlocks.customerId, mechanicId: chatBlocks.mechanicId })
    .from(chatBlocks)
    .where(inArray(chatBlocks.customerId, [...new Set(customerIds)]));
  for (const { customerId, mechanicId } of rows) apart.set(customerId, (apart.get(customerId) ?? new Set()).add(mechanicId));
  return apart;
}

export const madeBy = (userId: string) =>
  or(and(eq(chatBlocks.blockedBy, "customer"), eq(chatBlocks.customerId, userId)), and(eq(chatBlocks.blockedBy, "technician"), eq(chatBlocks.mechanicId, userId)));

/** Newest first. The other person's first name only (null: they gave none), with the booking to know them by. */
export async function listOwnChatBlocks(actor: Actor): Promise<{ id: string; name: string | null; bookingCode: string | null; at: Date }[]> {
  const rows = await requireDb()
    .select({ id: chatBlocks.id, fullName: profiles.fullName, bookingCode: bookings.code, at: chatBlocks.createdAt })
    .from(chatBlocks)
    .innerJoin(profiles, sql`${profiles.id} = IF(${chatBlocks.blockedBy} = 'customer', ${chatBlocks.mechanicId}, ${chatBlocks.customerId})`)
    .leftJoin(bookings, eq(bookings.id, chatBlocks.bookingId))
    .where(madeBy(actor.userId))
    .orderBy(desc(chatBlocks.createdAt), desc(chatBlocks.id));
  return rows.map(({ fullName, ...block }) => ({ ...block, name: firstName(fullName) }));
}

/** `technician`: their full name. `bookingCode`: only when it was made in another booking than this one. */
export type StaffChatBlock = { id: string; by: ChatSender; technician: string | null; at: Date; bookingCode: string | null };

/** The blocks between this booking's customer and its technician, and those made in this booking (its technician may have changed since). */
export async function chatBlocksForStaff(actor: Actor, booking: Pair & { id: string; city: string | null }): Promise<StaffChatBlock[]> {
  if (!hasPermission(actor, "booking.view", booking.city)) throw new AppError("FORBIDDEN");
  const here = eq(chatBlocks.bookingId, booking.id);
  const rows = await requireDb()
    .select({ id: chatBlocks.id, by: chatBlocks.blockedBy, technician: profiles.fullName, at: chatBlocks.createdAt, madeIn: chatBlocks.bookingId, code: bookings.code })
    .from(chatBlocks)
    .innerJoin(profiles, eq(profiles.id, chatBlocks.mechanicId))
    .leftJoin(bookings, eq(bookings.id, chatBlocks.bookingId))
    .where(and(eq(chatBlocks.customerId, booking.customerId), booking.mechanicId === null ? here : or(here, eq(chatBlocks.mechanicId, booking.mechanicId))))
    .orderBy(asc(chatBlocks.createdAt), asc(chatBlocks.id));
  return rows.map(({ madeIn, code, ...block }) => ({ ...block, bookingCode: madeIn === booking.id ? null : code }));
}
