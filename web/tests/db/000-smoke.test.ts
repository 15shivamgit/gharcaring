import { afterAll, describe, expect, it } from "vitest";
import { desc, eq, sql } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { analyticsEvents } from "@/lib/db/schema";

const db = requireDb();
const anonId = `test-${Date.now()}`;

afterAll(async () => {
  await db.delete(analyticsEvents).where(eq(analyticsEvents.anonId, anonId));
  await closeDb();
});

describe("database smoke (P0-T04)", () => {
  it("connects and reports a MySQL 8 / MariaDB 10.11+ server", async () => {
    const [rows] = await db.execute(sql`select version() as version`);
    const version = (rows as unknown as { version: string }[])[0]?.version ?? "";
    expect(version).toMatch(/^(8\.|9\.|1[0-9]\.)/);
  });

  it("runs the session in UTC", async () => {
    const [rows] = await db.execute(sql`select @@session.time_zone as tz`);
    const tz = (rows as unknown as { tz: string }[])[0]?.tz;
    expect(["+00:00", "UTC", "SYSTEM"]).toContain(tz);
  });

  it("uses utf8mb4 so Hindi text round-trips", async () => {
    await db.insert(analyticsEvents).values({
      anonId,
      event: "service_viewed",
      props: { service: "ac-repair", note: "एसी ठंडा नहीं कर रहा" },
    });
    const [row] = await db
      .select()
      .from(analyticsEvents)
      .where(eq(analyticsEvents.anonId, anonId))
      .orderBy(desc(analyticsEvents.id))
      .limit(1);
    expect(row?.props.note).toBe("एसी ठंडा नहीं कर रहा");
  });

  it("stores created_at in UTC (within a minute of now)", async () => {
    const [row] = await db
      .select({ createdAt: analyticsEvents.createdAt })
      .from(analyticsEvents)
      .where(eq(analyticsEvents.anonId, anonId))
      .limit(1);
    const drift = Math.abs((row?.createdAt.getTime() ?? 0) - Date.now());
    expect(drift).toBeLessThan(60_000);
  });
});
