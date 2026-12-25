import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/lib/auth/actor";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";

// AC-T02 (09 §6.7c): the 10,000-row cap and masking; the real query is covered by test:db (370).

const data = vi.hoisted(() => ({ listBookingsForExport: vi.fn() }));
const audit = vi.hoisted(() => ({ writeAudit: vi.fn() }));
vi.mock("@/lib/data/bookings", () => data);
vi.mock("@/lib/services/audit", () => audit);
vi.mock("@/lib/db/client", () => ({ requireDb: () => "db" }));
const { exportBookings, EXPORT_ROW_CAP } = await import("./bookings");

const actor = (role: "finance" | "ops_agent"): Actor => ({ userId: "u1", role: "admin", staff: { role, cities: [], permissions: ROLE_PERMISSIONS[role] } });
const row = (i: number) => ({
  code: `GC${i}`,
  createdAt: new Date("2026-12-08T04:30:00Z"),
  scheduledDate: "2026-12-09",
  timeSlot: "09_12",
  status: "pending",
  category: { nameEn: "AC repair" },
  city: "Patna",
  customerName: null,
  customerPhone: "+919876543210",
  mechanicName: null,
  source: "app",
  totalDuePaise: 49_950,
  customerPlanId: null as string | null,
});

beforeEach(() => vi.clearAllMocks());

describe("exportBookings", () => {
  it(`asks for one row past the cap and keeps ${EXPORT_ROW_CAP}; says it was capped`, async () => {
    data.listBookingsForExport.mockResolvedValue(Array.from({ length: EXPORT_ROW_CAP + 1 }, (_, i) => row(i)));
    const result = await exportBookings(actor("finance"), { status: "pending", page: 4 });
    expect(data.listBookingsForExport).toHaveBeenCalledWith(expect.anything(), { status: "pending", page: undefined, pageSize: undefined }, EXPORT_ROW_CAP + 1);
    expect(result).toMatchObject({ rows: EXPORT_ROW_CAP, capped: true });
    expect(audit.writeAudit).toHaveBeenCalledWith("db", expect.anything(), expect.objectContaining({ action: "booking.export", payload: expect.objectContaining({ rows: EXPORT_ROW_CAP, capped: true }) }));
  });

  it("IST time, rupees with paise, and a masked phone for the roles that see it masked", async () => {
    data.listBookingsForExport.mockResolvedValue([row(1)]);
    const { csv, capped } = await exportBookings(actor("ops_agent"), {});
    expect(capped).toBe(false);
    expect(csv.split("\r\n")[1]).toBe("GC1,2026-12-08 10:00,2026-12-09,09_12,pending,AC repair,Patna,,98•••••210,,app,499.50,");
  });

  it("a plan visit's receipt in the last column (P9-T09)", async () => {
    data.listBookingsForExport.mockResolvedValue([{ ...row(2), totalDuePaise: 0, customerPlanId: "0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b" }]);
    const { csv } = await exportBookings(actor("finance"), {});
    expect(csv.split("\r\n")[1]).toMatch(/,app,0\.00,GCP-2E3F4A5B$/);
  });
});
