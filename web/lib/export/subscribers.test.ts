import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/lib/auth/actor";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";

// AC-T23 (09 §6.7b): the subscribers CSV — cap, IST times, status; the query is covered by test:db (390).

const data = vi.hoisted(() => ({ listSubscribersForExport: vi.fn() }));
const audit = vi.hoisted(() => ({ writeAudit: vi.fn() }));
vi.mock("@/lib/data/admin-leads", () => data);
vi.mock("@/lib/services/audit", () => audit);
vi.mock("@/lib/db/client", () => ({ requireDb: () => "db" }));
const { exportSubscribers } = await import("./subscribers");
const { EXPORT_ROW_CAP } = await import("./bookings");

const owner: Actor = { userId: "u1", role: "admin", staff: { role: "super_admin", cities: [], permissions: ROLE_PERMISSIONS.super_admin } };
const row = (i: number, unsubscribed = false) => ({
  id: `s${i}`,
  phone: "+919876543210",
  email: null,
  channels: ["whatsapp", "sms"],
  source: "contact_page",
  consentAt: new Date("2026-12-08T04:30:00Z"),
  unsubscribedAt: unsubscribed ? new Date("2026-12-09T10:00:00Z") : null,
});

beforeEach(() => vi.clearAllMocks());

describe("exportSubscribers", () => {
  it(`keeps at most ${EXPORT_ROW_CAP} rows, says it was capped and writes the audit row`, async () => {
    data.listSubscribersForExport.mockResolvedValue(Array.from({ length: EXPORT_ROW_CAP + 1 }, (_, i) => row(i)));
    const result = await exportSubscribers(owner, { channel: "sms", page: 3 });
    expect(data.listSubscribersForExport).toHaveBeenCalledWith(owner, { channel: "sms", page: 3 }, EXPORT_ROW_CAP + 1);
    expect(result).toMatchObject({ rows: EXPORT_ROW_CAP, capped: true });
    expect(result.filename).toMatch(/^gharcare-subscribers-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(audit.writeAudit).toHaveBeenCalledWith(
      "db",
      owner,
      expect.objectContaining({ action: "subscriber.export", payload: { filters: { channel: "sms", page: undefined }, rows: EXPORT_ROW_CAP, capped: true } }),
    );
  });

  it("the header, IST times and the status columns", async () => {
    data.listSubscribersForExport.mockResolvedValue([row(1), row(2, true)]);
    const { csv, capped } = await exportSubscribers(owner, {});
    expect(capped).toBe(false);
    const lines = csv.replace(/^﻿/, "").split("\r\n");
    expect(lines[0]).toBe("phone,email,channels,source,consent_ist,status,unsubscribed_ist");
    expect(lines[1]).toBe("9876543210,,whatsapp sms,contact_page,2026-12-08 10:00,subscribed,");
    expect(lines[2]).toBe("9876543210,,whatsapp sms,contact_page,2026-12-08 10:00,unsubscribed,2026-12-09 15:30");
  });
});
