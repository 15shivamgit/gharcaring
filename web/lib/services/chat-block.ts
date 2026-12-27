import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { isUuid, uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { bookings, chatBlocks } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { chatOpen } from "@/lib/bookings/chat-rules";
import type { ChatBlockState } from "@/lib/chat/thread";
import { blockBetween, blockedSides, madeBy } from "@/lib/data/chat-blocks";
import { chatBlockInput, type ChatBlockInput } from "@/lib/validation/chat";
import { chatBookingColumns, readerOf } from "./chat";

/*
 * "Block" in the chat (P9-T14, 06 §19.6, ADR-042). While the customer or the technician blocks the
 * other, their chat is closed in every booking they share (./chat) and dispatch doesn't match them
 * (./dispatch). Bookings already assigned go on. The other person isn't told; staff can see it.
 *
 *   setChatBlock         from a booking's chat: block the other person, or undo it
 *   removeOwnChatBlock   from the profile's "Blocked in chat": undo one
 */

/**
 * setChatBlock(actor, bookingId, { blocked, assignedAt }) — whoever may read the booking's chat, also
 * once it has closed. The other person is the booking's customer, or its technician now: the
 * customer's page sends the assignment it shows, so that after a reassignment it isn't the new
 * technician, whom they haven't dealt with, who gets blocked (NOT_FOUND). Doing it twice changes nothing.
 */
export async function setChatBlock(actor: Actor, bookingId: string, input: ChatBlockInput | unknown, { now = new Date() }: { now?: Date } = {}): Promise<ChatBlockState> {
  const parsed = chatBlockInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.issues[0]?.message);
  const { blocked, assignedAt } = parsed.data;
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      // Locked, so no message is stored meanwhile and staff can't change the technician.
      const [booking] = await tx.select({ ...chatBookingColumns, assignedAt: bookings.assignedAt }).from(bookings).where(eq(bookings.id, bookingId)).for("update");
      if (!booking || booking.mechanicId === null) throw new AppError("NOT_FOUND");
      const me = await readerOf(tx, booking, bookingId, actor.userId, now);
      if (!me || (me === "customer" && (booking.assignedAt?.getTime() ?? null) !== assignedAt)) throw new AppError("NOT_FOUND");

      if (blocked) {
        await tx
          .insert(chatBlocks)
          .values({ id: uuidv7(), customerId: booking.customerId, mechanicId: booking.mechanicId, blockedBy: me, bookingId, createdAt: now })
          .onDuplicateKeyUpdate({ set: { id: sql`id` } }); // blocked before: that one stays
      } else {
        await tx.delete(chatBlocks).where(and(blockBetween(booking.customerId, booking.mechanicId), eq(chatBlocks.blockedBy, me)));
      }
      const sides = await blockedSides(tx, booking);
      return { open: chatOpen(booking, now) && sides.size === 0, blockedByMe: sides.has(me) };
    }),
  );
}

/** Only a block the caller made goes; one undone before, or another person's, changes nothing. */
export async function removeOwnChatBlock(actor: Actor, id: unknown): Promise<void> {
  if (!isUuid(id)) return;
  await requireDb()
    .delete(chatBlocks)
    .where(and(eq(chatBlocks.id, id), madeBy(actor.userId)));
}
