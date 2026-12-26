import "server-only";
import { and, count, eq, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { bookingMessages } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";

/*
 * What the admin pages show about a chat without opening it (P9-T13, 06 §19.5): numbers only, so
 * nothing here is audited. The messages come from lib/services/chat-moderation.ts.
 */

/** Reported by one side and not dealt with: not checked, hidden or deleted. */
export function openReport(): SQL {
  return and(isNotNull(bookingMessages.reportedAt), isNull(bookingMessages.reportCheckedAt), isNull(bookingMessages.hiddenAt), isNull(bookingMessages.deletedAt))!;
}

/** The booking page's Chat card before it is opened, or null when nobody wrote (`booking.view`, its city). */
export async function chatSummary(actor: Actor, booking: { id: string; city: string | null }): Promise<{ messages: number; reported: number } | null> {
  if (!hasPermission(actor, "booking.view", booking.city)) throw new AppError("FORBIDDEN");
  const [row] = await requireDb()
    .select({ messages: count(), reported: sql<number>`COALESCE(SUM(${openReport()}), 0)`.mapWith(Number) })
    .from(bookingMessages)
    .where(eq(bookingMessages.bookingId, booking.id));
  return row && row.messages > 0 ? row : null;
}
