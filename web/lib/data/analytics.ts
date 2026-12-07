import "server-only";
import { desc, eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { analyticsEvents } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import type { AnalyticsEvent, EventPayload } from "@/lib/analytics/events";

/*
 * analytics_events (03-data-model §3a): inserted only by /api/events with an already validated
 * payload; read only by staff (`reports.view` = admin for now). Never read from the client.
 */

export async function recordEvent(payload: EventPayload, userId: string | null): Promise<void> {
  await requireDb().insert(analyticsEvents).values({
    event: payload.event,
    anonId: payload.anonId,
    props: payload.props as Record<string, string | number | boolean>,
    userId,
  });
}

export async function listRecentEvents(actor: Actor, { event, limit = 100 }: { event?: AnalyticsEvent; limit?: number } = {}) {
  if (!hasPermission(actor, "reports.view")) throw new AppError("FORBIDDEN");
  return requireDb()
    .select()
    .from(analyticsEvents)
    .where(event ? eq(analyticsEvents.event, event) : undefined)
    .orderBy(desc(analyticsEvents.id))
    .limit(Math.min(Math.max(limit, 1), 500));
}
