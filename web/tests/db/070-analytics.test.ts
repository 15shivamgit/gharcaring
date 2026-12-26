import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { analyticsEvents } from "@/lib/db/schema";
import { listRecentEvents, recordEvent } from "@/lib/data/analytics";
import { eventPayload } from "@/lib/analytics/events";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { createTestUser, deleteTestUsers } from "./helpers";

// P0-T12: first-party analytics events (ADR-018).

const db = requireDb();
const anonId = `test${Date.now()}abcdef`;
let admin: Actor;
let customer: Actor;

beforeAll(async () => {
  admin = await createTestUser("admin");
  customer = await createTestUser("customer");
});

afterAll(async () => {
  await db.delete(analyticsEvents).where(eq(analyticsEvents.anonId, anonId));
  await deleteTestUsers([admin.userId, customer.userId]);
  await closeDb();
});

describe("analytics events", () => {
  it("stores a validated event with its props, and nothing that says who sent it", async () => {
    await recordEvent(eventPayload.parse({ event: "booking_step_viewed", anonId, props: { step: 1, service: "ac-repair" } }));
    await recordEvent(eventPayload.parse({ event: "page_view", anonId, props: { path: "/en" } }));
    const rows = await db.select().from(analyticsEvents).where(eq(analyticsEvents.anonId, anonId)).orderBy(analyticsEvents.id);
    expect(rows.map((r) => [r.event, r.props])).toEqual([
      ["booking_step_viewed", { step: 1, service: "ac-repair" }],
      ["page_view", { path: "/en" }],
    ]);
    expect(rows[0]!.createdAt).toBeInstanceOf(Date);
    // The privacy policy: visit statistics carry no personal data, so the table has no user id (P8-T19).
    const [stored] = (await db.execute(sql`SELECT * FROM analytics_events WHERE anon_id = ${anonId} LIMIT 1`)) as unknown as [Record<string, unknown>[]];
    expect(Object.keys(stored[0]!).sort()).toEqual(["anon_id", "created_at", "event", "id", "props"]);
  });

  it("only staff read events", async () => {
    const rows = await listRecentEvents(admin, { event: "booking_step_viewed", limit: 5 });
    expect(rows.some((r) => r.anonId === anonId)).toBe(true);
    await expect(listRecentEvents(customer)).rejects.toBeInstanceOf(AppError);
  });
});
