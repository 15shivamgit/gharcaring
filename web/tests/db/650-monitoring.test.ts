import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, gte } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { notifications } from "@/lib/db/schema";
import { checkHealthKey, databaseState } from "@/lib/monitoring/health";
import { REPEAT_MS, watchOps } from "@/lib/services/ops-watch";
import type { Actor } from "@/lib/auth/actor";
import { createTestStaff, deleteTestUsers } from "./helpers";

// P8-T08: the health check's database probe and key, and the ops-watch alert with its repeat rule.

const db = requireDb();
const created: string[] = [];
const started = new Date(Date.now() - 1000);
let owner: Actor;
let finance: Actor;

beforeAll(async () => {
  owner = await createTestStaff("super_admin");
  finance = await createTestStaff("finance");
  created.push(owner.userId, finance.userId);
});

afterAll(async () => {
  await db.delete(notifications).where(and(eq(notifications.type, "ops_alert"), gte(notifications.createdAt, started)));
  await deleteTestUsers(created);
  await closeDb();
});

describe("health", () => {
  it("the database answers; slow or failing counts as down", async () => {
    expect(await databaseState()).toBe("up");
    expect(await databaseState({ timeoutMs: 20, ping: () => new Promise(() => {}) })).toBe("down");
    expect(await databaseState({ ping: () => Promise.reject(new Error("gone away")) })).toBe("down");
    expect(await databaseState({ ping: () => Promise.reject("odd") })).toBe("down");
  });

  it("the monitor's key", () => {
    const secret = "k".repeat(24);
    expect(checkHealthKey(secret, secret)).toBe("ok");
    expect(checkHealthKey("wrong", secret)).toBe("denied");
    expect(checkHealthKey(null, secret)).toBe("denied");
    expect(checkHealthKey(secret, "short")).toBe("off");
    expect(checkHealthKey(secret, undefined)).toBe("off");
  });
});

describe("ops watch", () => {
  it("red lines alert staff who can open Integrations health; the same list waits 6 hours", async () => {
    // A test database has jobs that never ran, so something is always red here.
    const now = new Date();
    const first = await watchOps({ now });
    expect(first.red.length).toBeGreaterThan(0);
    expect(first.notified).toBeGreaterThan(0);
    const mine = (userId: string) => db.select({ params: notifications.params }).from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.type, "ops_alert")));
    expect(await mine(owner.userId)).toEqual([{ params: { count: first.red.length, items: first.red.join(", ") } }]);
    expect(await mine(finance.userId)).toEqual([]); // no settings.edit

    expect((await watchOps({ now: new Date(now.getTime() + 60_000) })).notified).toBe(0);
    expect((await watchOps({ now: new Date(now.getTime() + REPEAT_MS + 60_000) })).notified).toBeGreaterThan(0);
    expect(await mine(owner.userId)).toHaveLength(2);
  });
});
