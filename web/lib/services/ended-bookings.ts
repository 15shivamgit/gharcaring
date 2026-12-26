import "server-only";
import { and, asc, eq, gt, lte, or, type SQL } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { bookings } from "@/lib/db/schema";

const PAGE = 200;

type Walk = {
  /** The cron job's name, for the log. */
  job: string;
  /** Bookings completed or cancelled at this moment or before. */
  endedBy: Date;
  /** What is left to delete, e.g. `exists(…the booking's photos)`. */
  has: SQL;
  /** On `clock`: no new booking after this. */
  stopAt: number;
  clock: () => number;
};

/**
 * What a booking may keep only for a while (its photos, its chat: guides/05 §6) is deleted by calling
 * `clean` for one ended booking after the other, until `stopAt`. One that fails is logged and left for
 * the next run while the others go on; the walk then ends with its error, so Integrations health shows
 * the job as failed.
 */
export async function cleanEndedBookings({ job, endedBy, has, stopAt, clock }: Walk, clean: (bookingId: string) => Promise<void>): Promise<void> {
  const ended = or(and(eq(bookings.status, "completed"), lte(bookings.completedAt, endedBy)), and(eq(bookings.status, "cancelled"), lte(bookings.cancelledAt, endedBy)));
  const errors: unknown[] = [];
  let after: string | null = null;
  let more = true;
  while (more) {
    const due: { id: string }[] = await requireDb()
      .select({ id: bookings.id })
      .from(bookings)
      .where(and(ended, after ? gt(bookings.id, after) : undefined, has))
      .orderBy(asc(bookings.id))
      .limit(PAGE);
    more = due.length === PAGE;
    for (const { id } of due) {
      if (clock() >= stopAt) {
        more = false;
        break;
      }
      after = id;
      try {
        await clean(id);
      } catch (error) {
        console.error(`[${job}] booking failed`, id, error instanceof Error ? error.message : error);
        errors.push(error);
      }
    }
  }
  if (errors.length > 0) throw errors[0];
}
