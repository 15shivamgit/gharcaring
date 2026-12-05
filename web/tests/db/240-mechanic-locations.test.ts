import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { mechanicLocations, mechanics } from "@/lib/db/schema";
import { setStaleMechanicsOffline, updateMechanicLocation } from "@/lib/services/locations";
import { setMechanicStatus, setOnline } from "@/lib/services/mechanics";
import { getOwnMechanicStatus } from "@/lib/data/mechanics";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P4-T06 (03-data-model `mechanic_locations`, 07-module-live-tracking §3/§7): the last-known
// location — saved at most every 30 s, only while approved and online — and the stale-online job.

const db = requireDb();
const users: string[] = [];
const FIX = { lat: 25.41823, lng: 86.1272, heading: 90, accuracy: 35 };
const T0 = new Date("2026-12-05T06:00:00.000Z");
const at = (ms: number) => new Date(T0.getTime() + ms);
const MIN = 60_000;

let admin: Actor;

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function mechanic(status: "approved" | "pending_review" = "approved") {
  const m = await createTestMechanic(status);
  users.push(m.userId);
  return m;
}

async function onlineMechanic() {
  const m = await mechanic();
  await setOnline(m, true);
  return m;
}

const locationOf = async (id: string) => (await db.select().from(mechanicLocations).where(eq(mechanicLocations.mechanicId, id)))[0];
const stateOf = async (id: string) =>
  (await db.select({ isOnline: mechanics.isOnline, onlineSince: mechanics.onlineSince }).from(mechanics).where(eq(mechanics.id, id)))[0]!;

beforeAll(async () => {
  const a = await createTestUser("admin");
  users.push(a.userId);
  admin = a;
});

afterAll(async () => {
  await deleteTestUsers(users);
  await closeDb();
});

describe("setOnline and online_since", () => {
  it("records when they went online and clears it when they go offline or are suspended", async () => {
    const m = await mechanic();
    const before = Date.now();
    await setOnline(m, true);
    const on = await stateOf(m.userId);
    expect(on.isOnline).toBe(true);
    expect(on.onlineSince!.getTime()).toBeGreaterThanOrEqual(before - 1_000);
    expect((await getOwnMechanicStatus(m)).isOnline).toBe(true);

    await setOnline(m, false);
    expect(await stateOf(m.userId)).toEqual({ isOnline: false, onlineSince: null });

    await setOnline(m, true);
    await setMechanicStatus(admin, m.userId, "suspended", "Testing the stale job");
    expect(await stateOf(m.userId)).toEqual({ isOnline: false, onlineSince: null });
  });
});

describe("updateMechanicLocation", () => {
  it("saves the fix of an approved, online mechanic and overwrites it — one row, no history", async () => {
    const m = await onlineMechanic();
    expect(await updateMechanicLocation(m, FIX, { now: T0 })).toEqual({ saved: true, online: true });
    expect(await locationOf(m.userId)).toEqual({ mechanicId: m.userId, lat: 25.41823, lng: 86.1272, heading: 90, accuracyM: 35, updatedAt: T0 });

    // < 30 s later: ignored, the row is unchanged.
    expect(await updateMechanicLocation(m, { ...FIX, lat: 25.5 }, { now: at(29_999) })).toEqual({ saved: false, online: true });
    expect((await locationOf(m.userId))!.lat).toBe(25.41823);

    // 30 s later: overwritten (no heading/accuracy from this phone).
    expect(await updateMechanicLocation(m, { lat: 25.5, lng: 86.2 }, { now: at(30_000) })).toEqual({ saved: true, online: true });
    expect(await locationOf(m.userId)).toEqual({ mechanicId: m.userId, lat: 25.5, lng: 86.2, heading: null, accuracyM: null, updatedAt: at(30_000) });
    expect(await db.select().from(mechanicLocations).where(eq(mechanicLocations.mechanicId, m.userId))).toHaveLength(1);
  });

  it("doesn't save a fix worse than 1 km, but keeps them online", async () => {
    const m = await onlineMechanic();
    expect(await updateMechanicLocation(m, { ...FIX, accuracy: 1500 }, { now: T0 })).toEqual({ saved: false, online: true });
    expect(await locationOf(m.userId)).toBeUndefined();
    expect(await updateMechanicLocation(m, { ...FIX, accuracy: 1000 }, { now: T0 })).toEqual({ saved: true, online: true });
  });

  it("tells an offline or unapproved mechanic to stop, and saves nothing", async () => {
    const offline = await mechanic();
    expect(await updateMechanicLocation(offline, FIX, { now: T0 })).toEqual({ saved: false, online: false });
    const pending = await mechanic("pending_review");
    await db.update(mechanics).set({ isOnline: true }).where(eq(mechanics.id, pending.userId)); // can't happen via setOnline
    expect(await updateMechanicLocation(pending, FIX, { now: T0 })).toEqual({ saved: false, online: false });
    expect(await locationOf(offline.userId)).toBeUndefined();
    expect(await locationOf(pending.userId)).toBeUndefined();
  });

  it("refuses non-mechanics and implausible input", async () => {
    const customer = await createTestUser("customer");
    users.push(customer.userId);
    await rejects(updateMechanicLocation(customer, FIX), "FORBIDDEN");
    const noRow = await createTestUser("mechanic");
    users.push(noRow.userId);
    await rejects(updateMechanicLocation(noRow, FIX), "FORBIDDEN");

    const m = await onlineMechanic();
    for (const bad of [
      { ...FIX, lat: 51.5, lng: -0.12 }, // London
      { ...FIX, heading: 360 },
      { ...FIX, accuracy: -1 },
      { ...FIX, lat: "25.4" },
      { ...FIX, extra: 1 },
      { lat: 25.4 },
      null,
    ]) {
      await rejects(updateMechanicLocation(m, bad), "VALIDATION");
    }
    expect(await locationOf(m.userId)).toBeUndefined();
  });
});

describe("setStaleMechanicsOffline", () => {
  it("sets offline only online mechanics with neither a location nor going online in 20 min", async () => {
    const NOW = new Date();
    const ago = (minutes: number) => new Date(NOW.getTime() - minutes * MIN);
    const setup = async (onlineSince: Date | null, locationAt: Date | null) => {
      const m = await mechanic();
      await db.update(mechanics).set({ isOnline: true, onlineSince }).where(eq(mechanics.id, m.userId));
      if (locationAt) await db.insert(mechanicLocations).values({ mechanicId: m.userId, ...{ lat: 25.4, lng: 86.1 }, updatedAt: locationAt });
      return m.userId;
    };
    const quiet = await setup(ago(25), ago(21)); // app closed 21 min ago
    const neverSent = await setup(ago(21), null); // location blocked since going online
    const legacy = await setup(null, null); // online from before online_since existed
    const sending = await setup(ago(120), ago(1));
    const justOnline = await setup(ago(2), null); // first fix not here yet
    const onTheEdge = await setup(ago(30), ago(19));

    const result = await setStaleMechanicsOffline({ now: NOW });
    expect(result.setOffline).toBeGreaterThanOrEqual(3); // others' leftovers in the shared dev DB too
    for (const id of [quiet, neverSent, legacy]) expect(await stateOf(id)).toEqual({ isOnline: false, onlineSince: null });
    for (const id of [sending, justOnline, onTheEdge]) expect((await stateOf(id)).isOnline).toBe(true);
    // The quiet mechanic's last-known row stays for now (24 h after going offline).
    expect(await locationOf(quiet)).toBeDefined();

    // Safe to run twice.
    await setStaleMechanicsOffline({ now: NOW });
    for (const id of [sending, justOnline, onTheEdge]) expect((await stateOf(id)).isOnline).toBe(true);
  });

  it("a fix that arrives in time keeps them online; an offline mechanic can't post their way back", async () => {
    // Real time, and only this mechanic's timestamps moved back (the dev DB is shared).
    const m = await onlineMechanic();
    const NOW = new Date();
    await db.update(mechanics).set({ onlineSince: new Date(NOW.getTime() - 25 * MIN) }).where(eq(mechanics.id, m.userId));
    await updateMechanicLocation(m, FIX, { now: new Date(NOW.getTime() - 5 * MIN) });
    await setStaleMechanicsOffline({ now: NOW });
    expect((await stateOf(m.userId)).isOnline).toBe(true);

    // Then the app goes quiet: the fix is 21 min old at the next run.
    await db.update(mechanicLocations).set({ updatedAt: new Date(NOW.getTime() - 21 * MIN) }).where(eq(mechanicLocations.mechanicId, m.userId));
    await setStaleMechanicsOffline({ now: NOW });
    expect((await stateOf(m.userId)).isOnline).toBe(false);
    expect(await updateMechanicLocation(m, FIX, { now: NOW })).toEqual({ saved: false, online: false });
  });

  it("deletes the last-known row of a mechanic offline for 24 h, never an online one's", async () => {
    const NOW = new Date();
    const offlineOld = await mechanic();
    const offlineRecent = await mechanic();
    const onlineOld = await mechanic();
    await db.update(mechanics).set({ isOnline: true, onlineSince: NOW }).where(eq(mechanics.id, onlineOld.userId));
    const row = (hoursAgo: number) => ({ lat: 25.4, lng: 86.1, updatedAt: new Date(NOW.getTime() - hoursAgo * 60 * MIN) });
    await db.insert(mechanicLocations).values([
      { mechanicId: offlineOld.userId, ...row(25) },
      { mechanicId: offlineRecent.userId, ...row(2) },
      { mechanicId: onlineOld.userId, ...row(25) },
    ]);

    const result = await setStaleMechanicsOffline({ now: NOW });
    expect(result.cleared).toBeGreaterThanOrEqual(1);
    expect(await locationOf(offlineOld.userId)).toBeUndefined();
    expect(await locationOf(offlineRecent.userId)).toBeDefined();
    expect(await locationOf(onlineOld.userId)).toBeDefined(); // just went online: the grace period
  });
});
