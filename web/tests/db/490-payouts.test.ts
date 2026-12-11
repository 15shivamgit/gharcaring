import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { adminAuditLog, mechanicLedger, mechanics, profiles } from "@/lib/db/schema";
import type { LedgerEntryType } from "@/lib/db/schema/enums";
import { dueAt, listPayoutsDue, listRecentPayouts } from "@/lib/data/payouts";
import { getMyEarnings } from "@/lib/data/ledger";
import { recordPayout } from "@/lib/services/payouts";
import { exportPayouts } from "@/lib/export/payouts";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { createTestMechanic, createTestStaff, deleteTestUsers } from "./helpers";

// P7-T06 (09 §6.5, 03 §mechanic_ledger): the weekly payout run. Due at a cut-off = job entries
// before the end of that IST day + every payout / adjustment; a payout is −amount when GharCare
// pays, +amount when the partner pays; references are unique per partner.

const db = requireDb();
const created: string[] = [];
const ist = (local: string) => new Date(`${local}+05:30`);
const NOW = ist("2026-12-11T12:00:00"); // a Friday: the default cut-off is Sunday 2026-12-06
const UNTIL = "2026-12-06";
const BEFORE = ist("2026-12-05T15:00:00");
const AFTER = ist("2026-12-08T10:00:00");
const RUN = `Po${uuidv7().replace(/-/g, "").slice(-8)}`;

let finance: Actor;
let gayaFinance: Actor;
let ops: Actor;
let a: Actor & { phone: string }; // GharCare owes: 1,000 earned − 200 commission before; 500 after
let b: Actor & { phone: string }; // owes GharCare: kept 1,000 cash, commission 200
let c: Actor & { phone: string }; // only work after the cut-off
let gaya: Actor & { phone: string };
let inHouse: Actor & { phone: string };

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function partner(name: string, city: string | null = "Patna") {
  const m = await createTestMechanic("approved");
  created.push(m.userId);
  await db.update(profiles).set({ fullName: `${RUN} ${name}` }).where(eq(profiles.id, m.userId));
  await db.update(mechanics).set({ baseCity: city, upiId: `${name.toLowerCase()}@okaxis` }).where(eq(mechanics.id, m.userId));
  return m;
}

async function entry(m: Actor, entryType: LedgerEntryType, amountPaise: number, createdAt: Date) {
  await db.insert(mechanicLedger).values({ id: uuidv7(), mechanicId: m.userId, entryType, amountPaise, createdAt });
}

const pay = (m: Actor, amountPaise: number, reference: string, by: Actor = finance, until = UNTIL) =>
  recordPayout(by, { mechanicId: m.userId, until, amountPaise, reference }, { now: NOW });

beforeAll(async () => {
  finance = await createTestStaff("finance");
  gayaFinance = await createTestStaff("finance", ["Gaya"]);
  ops = await createTestStaff("ops_agent");
  created.push(finance.userId, gayaFinance.userId, ops.userId);
  a = await partner("Asha");
  b = await partner("Bablu");
  c = await partner("Chandan");
  gaya = await partner("Gaurav", "Patna");
  inHouse = await partner("Inder");
  await db.update(mechanics).set({ employmentType: "in_house" }).where(eq(mechanics.id, inHouse.userId));

  await entry(a, "job_earning", 100_000, BEFORE);
  await entry(a, "commission", -20_000, BEFORE);
  await entry(a, "job_earning", 50_000, AFTER);
  await entry(b, "job_earning", 100_000, BEFORE);
  await entry(b, "commission", -20_000, BEFORE);
  await entry(b, "collected", -100_000, BEFORE);
  await entry(c, "job_earning", 40_000, AFTER);
  await entry(gaya, "job_earning", 10_000, BEFORE);
  await entry(inHouse, "job_earning", 10_000, BEFORE);
});

afterAll(async () => {
  await deleteTestUsers(created);
  await closeDb();
});

describe("what is due at a cut-off", () => {
  it("counts job entries up to the end of the day, the balance counts everything", async () => {
    expect(await dueAt(db, a.userId, UNTIL)).toEqual({ duePaise: 80_000, balancePaise: 130_000 });
    expect(await dueAt(db, a.userId, "2026-12-08")).toEqual({ duePaise: 130_000, balancePaise: 130_000 });
    expect(await dueAt(db, b.userId, UNTIL)).toEqual({ duePaise: -20_000, balancePaise: -20_000 });
    expect(await dueAt(db, c.userId, UNTIL)).toEqual({ duePaise: 0, balancePaise: 40_000 });
  });

  it("lists partners with something due, biggest first, with both totals", async () => {
    const all = await listPayoutsDue(finance, { until: UNTIL, tab: "all", q: RUN });
    expect(all.rows.map((r) => r.mechanicId)).toEqual([a.userId, b.userId, gaya.userId]);
    const row = all.rows[0]!;
    expect(row).toMatchObject({ name: `${RUN} Asha`, phone: a.phone, city: "Patna", upiId: "asha@okaxis", duePaise: 80_000, balancePaise: 130_000 });
    expect(all.toPay).toEqual({ partners: 2, paise: 90_000 });
    expect(all.toCollect).toEqual({ partners: 1, paise: 20_000 });

    expect((await listPayoutsDue(finance, { until: UNTIL, tab: "pay", q: RUN })).rows.map((r) => r.mechanicId)).toEqual([a.userId, gaya.userId]);
    expect((await listPayoutsDue(finance, { until: UNTIL, tab: "collect", q: RUN })).rows.map((r) => r.mechanicId)).toEqual([b.userId]);
    const later = await listPayoutsDue(finance, { until: "2026-12-08", tab: "pay", q: RUN });
    expect(later.rows.map((r) => [r.mechanicId, r.duePaise])).toEqual([
      [a.userId, 130_000],
      [c.userId, 40_000],
      [gaya.userId, 10_000],
    ]);
  });

  it("searches by name or phone; keeps to the staff member's cities", async () => {
    expect((await listPayoutsDue(finance, { until: UNTIL, tab: "all", q: `${RUN} Bab` })).rows.map((r) => r.mechanicId)).toEqual([b.userId]);
    expect((await listPayoutsDue(finance, { until: UNTIL, tab: "all", q: b.phone.slice(-10) })).rows.map((r) => r.mechanicId)).toEqual([b.userId]);
    await db.update(mechanics).set({ baseCity: "Gaya" }).where(eq(mechanics.id, gaya.userId));
    expect((await listPayoutsDue(gayaFinance, { until: UNTIL, tab: "all", q: RUN })).rows.map((r) => r.mechanicId)).toEqual([gaya.userId]);
  });
});

describe("recording a payout", () => {
  it("part pays, refuses more than due and a used reference, then settles the rest", async () => {
    expect(await pay(a, 30_000, "UTR-A-0001")).toMatchObject({ amountPaise: -30_000, duePaise: 80_000 });
    expect(await dueAt(db, a.userId, UNTIL)).toEqual({ duePaise: 50_000, balancePaise: 100_000 });
    await rejects(pay(a, 50_001, "UTR-A-0002"), "PAYOUT_TOO_MUCH");
    await rejects(pay(a, 10_000, "UTR-A-0001"), "PAYOUT_REFERENCE_USED");
    await pay(a, 50_000, " UTR-A-0002 ");
    expect(await dueAt(db, a.userId, UNTIL)).toEqual({ duePaise: 0, balancePaise: 50_000 });
    await rejects(pay(a, 100, "UTR-A-0003"), "NOT_ALLOWED");
    expect((await listPayoutsDue(finance, { until: UNTIL, tab: "pay", q: RUN })).rows.map((r) => r.mechanicId)).not.toContain(a.userId);

    const [entry] = await db.select().from(mechanicLedger).where(and(eq(mechanicLedger.mechanicId, a.userId), eq(mechanicLedger.reference, "UTR-A-0002")));
    expect(entry).toMatchObject({ entryType: "payout", amountPaise: -50_000, note: `up to ${UNTIL}`, createdBy: finance.userId, createdAt: NOW });
    const audits = await db.select().from(adminAuditLog).where(and(eq(adminAuditLog.adminId, finance.userId), eq(adminAuditLog.action, "payout.record")));
    expect(audits).toHaveLength(2);
    expect(audits.map((x) => x.targetId)).toEqual([a.userId, a.userId]);
  });

  it("records money the partner paid as a + entry; another partner may reuse a reference", async () => {
    expect(await pay(b, 20_000, "UTR-A-0001")).toMatchObject({ amountPaise: 20_000, duePaise: -20_000 });
    expect(await dueAt(db, b.userId, UNTIL)).toEqual({ duePaise: 0, balancePaise: 0 });
  });

  it("shows recent payouts with who recorded them, in the staff member's cities", async () => {
    const recent = (await listRecentPayouts(finance)).filter((p) => p.name?.startsWith(RUN));
    expect(recent.map((p) => [p.mechanicId, p.amountPaise, p.reference])).toEqual(
      expect.arrayContaining([
        [a.userId, -30_000, "UTR-A-0001"],
        [a.userId, -50_000, "UTR-A-0002"],
        [b.userId, 20_000, "UTR-A-0001"],
      ]),
    );
    expect(recent.every((p) => p.byName === null || typeof p.byName === "string")).toBe(true);
    expect((await listRecentPayouts(gayaFinance)).filter((p) => p.name?.startsWith(RUN))).toEqual([]);
  });

  it("the partner sees the payout on their earnings", async () => {
    const earnings = await getMyEarnings(a, { period: "month", now: NOW });
    expect(earnings.balancePaise).toBe(50_000);
    expect(earnings.settlements.map((s) => [s.entryType, s.amountPaise])).toEqual([
      ["payout", -50_000],
      ["payout", -30_000],
    ]);
  });

  it("refuses a future or bad cut-off, bad input, in-house, other cities and unknown partners", async () => {
    await rejects(pay(gaya, 100, "UTR-G-0001", finance, "2026-12-12"), "VALIDATION");
    await rejects(pay(gaya, 100, "abc"), "VALIDATION");
    await rejects(pay(gaya, 0, "UTR-G-0001"), "VALIDATION");
    await rejects(recordPayout(finance, { mechanicId: "x", until: UNTIL, amountPaise: 100, reference: "UTR-G-0001" }, { now: NOW }), "VALIDATION");
    await rejects(pay(inHouse, 100, "UTR-I-0001"), "NOT_FOUND");
    await rejects(recordPayout(finance, { mechanicId: uuidv7(), until: UNTIL, amountPaise: 100, reference: "UTR-X-0001" }, { now: NOW }), "NOT_FOUND");
    await rejects(pay(b, 100, "UTR-B-0009", gayaFinance), "NOT_FOUND");
    expect(await pay(gaya, 10_000, "UTR-G-0001", gayaFinance)).toMatchObject({ amountPaise: -10_000 });
  });

  it("is staff with payout.manage only", async () => {
    await rejects(pay(c, 100, "UTR-C-0001", ops), "FORBIDDEN");
    await rejects(pay(c, 100, "UTR-C-0001", c), "FORBIDDEN");
    await rejects(listPayoutsDue(ops, { until: UNTIL, tab: "pay" }), "FORBIDDEN");
    await rejects(listRecentPayouts(ops), "FORBIDDEN");
    await rejects(exportPayouts(ops, { until: UNTIL, tab: "pay" }), "FORBIDDEN");
  });
});

describe("the payout CSV", () => {
  it("has the list as filtered, 10-digit phones and bank details, and is audited", async () => {
    const out = await exportPayouts(finance, { until: "2026-12-08", tab: "all", q: RUN });
    const lines = out.csv.replace(/^﻿/, "").trimEnd().split("\r\n");
    expect(lines[0]).toBe("partner_id,name,phone,city,upi_id,bank_account_name,bank_last4,bank_ifsc,direction,due_inr,up_to");
    expect(out.rows).toBe(2);
    expect(lines.slice(1)).toEqual([
      `${a.userId},${RUN} Asha,${a.phone.slice(-10)},Patna,asha@okaxis,,,,pay,500.00,2026-12-08`,
      `${c.userId},${RUN} Chandan,${c.phone.slice(-10)},Patna,chandan@okaxis,,,,pay,400.00,2026-12-08`,
    ]);
    expect(out.filename).toBe("gharcare-payouts-up-to-2026-12-08.csv");
    const [audit] = await db.select().from(adminAuditLog).where(and(eq(adminAuditLog.adminId, finance.userId), eq(adminAuditLog.action, "payout.export")));
    expect(audit?.payload).toMatchObject({ until: "2026-12-08", tab: "all", rows: 2 });
  });
});
