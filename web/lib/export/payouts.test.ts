import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/lib/auth/actor";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";

// P7-T06 (09 §6.5): the payout CSV's columns, directions and audit; the real query is covered by test:db (490).

const data = vi.hoisted(() => ({ listPayoutsDue: vi.fn() }));
const audit = vi.hoisted(() => ({ writeAudit: vi.fn() }));
vi.mock("@/lib/data/payouts", () => data);
vi.mock("@/lib/services/audit", () => audit);
vi.mock("@/lib/db/client", () => ({ requireDb: () => "db" }));
const { exportPayouts } = await import("./payouts");

const actor: Actor = { userId: "u1", role: "admin", staff: { role: "finance", cities: [], permissions: ROLE_PERMISSIONS.finance } };
const row = { mechanicId: "m1", name: "Ramesh Kumar", phone: "+919876543210", city: "Patna", upiId: "ramesh@okaxis", bankAccountName: null, bankLast4: null, bankIfsc: null, balancePaise: 0 };

beforeEach(() => vi.clearAllMocks());

describe("exportPayouts", () => {
  it("one line per partner: 10-digit phone, direction and rupees; audited with the filter", async () => {
    data.listPayoutsDue.mockResolvedValue({
      rows: [
        { ...row, duePaise: 144_050 },
        { ...row, mechanicId: "m2", name: "Pappu Singh", city: null, upiId: null, bankAccountName: "Pappu Singh", bankLast4: "4321", bankIfsc: "SBIN0001234", duePaise: -30_000 },
      ],
    });
    const out = await exportPayouts(actor, { until: "2026-12-06", tab: "all", q: "a" });
    expect(data.listPayoutsDue).toHaveBeenCalledWith(actor, { until: "2026-12-06", tab: "all", q: "a" });
    expect(out.csv.replace(/^﻿/, "").split("\r\n")).toEqual([
      "partner_id,name,phone,city,upi_id,bank_account_name,bank_last4,bank_ifsc,direction,due_inr,up_to",
      "m1,Ramesh Kumar,9876543210,Patna,ramesh@okaxis,,,,pay,1440.50,2026-12-06",
      "m2,Pappu Singh,9876543210,,,Pappu Singh,4321,SBIN0001234,collect,300.00,2026-12-06",
      "",
    ]);
    expect(out).toMatchObject({ filename: "gharcare-payouts-up-to-2026-12-06.csv", rows: 2, capped: false });
    expect(audit.writeAudit).toHaveBeenCalledWith("db", actor, { action: "payout.export", targetTable: "mechanic_ledger", payload: { until: "2026-12-06", tab: "all", q: "a", rows: 2 } });
  });

  it("no search is stored as null", async () => {
    data.listPayoutsDue.mockResolvedValue({ rows: [] });
    expect((await exportPayouts(actor, { until: "2026-12-06", tab: "pay" })).rows).toBe(0);
    expect(audit.writeAudit).toHaveBeenCalledWith("db", actor, expect.objectContaining({ payload: { until: "2026-12-06", tab: "pay", q: null, rows: 0 } }));
  });
});
