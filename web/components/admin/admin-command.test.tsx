import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/messages/en.json";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import type { StaffRole } from "@/lib/db/schema/enums";

// AC-T02: the palette gets the pages and shortcuts the role allows.

const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
vi.mock("@/lib/actions/admin-search", () => ({ adminSearchAction: vi.fn() }));
vi.mock("@/components/admin/kit/command-center", () => ({ CommandCenter: () => null }));
const { AdminCommand } = await import("./admin-command");

const as = (role: StaffRole) => auth.getSession.mockResolvedValue({ actor: { userId: "u1", role: "admin", staff: { role, cities: [], permissions: ROLE_PERMISSIONS[role] } } });
const props = async () => ((await AdminCommand({ t: en, locale: "en" })) as { props: Record<string, unknown> } | null)?.props;

beforeEach(() => auth.getSession.mockReset());

describe("AdminCommand", () => {
  it("nothing for someone who isn't active staff", async () => {
    auth.getSession.mockResolvedValue(null);
    expect(await props()).toBeUndefined();
    auth.getSession.mockResolvedValue({ actor: { userId: "u1", role: "admin", staff: null } });
    expect(await props()).toBeUndefined();
  });

  it("an ops agent: built pages they can open, bookings and new-booking shortcuts", async () => {
    as("ops_agent");
    const p = await props();
    expect(p?.pages).toEqual([
      { label: en.admin.dashboard, href: "/en/admin" },
      { label: en.admin.bookings, href: "/en/admin/bookings" },
      { label: en.admin.dispatch, href: "/en/admin/dispatch" },
      { label: en.admin.liveMap, href: "/en/admin/live-map" },
      { label: en.admin.revisits, href: "/en/admin/revisits" },
      { label: en.admin.partners, href: "/en/admin/partners" },
      { label: en.admin.qualityNav, href: "/en/admin/quality" },
      { label: en.admin.customers, href: "/en/admin/customers" },
      { label: en.admin.complaints, href: "/en/admin/complaints" },
      { label: en.admin.leads, href: "/en/admin/leads" },
      { label: en.admin.reports, href: "/en/admin/reports/funnel" },
    ]);
    expect(p?.links).toEqual({ dashboard: "/en/admin", bookings: "/en/admin/bookings", newBooking: "/en/admin/bookings/new" });
    expect(p?.labels).toBe(en.admin.kit);
  });

  it("a content editor: dashboard, website, communication and reports, no booking shortcuts", async () => {
    as("content_editor");
    const p = await props();
    expect(p?.pages).toEqual([
      { label: en.admin.dashboard, href: "/en/admin" },
      { label: en.admin.website, href: "/en/admin/website" },
      { label: en.admin.communication, href: "/en/admin/communication" },
      { label: en.admin.reports, href: "/en/admin/reports/funnel" },
    ]);
    expect(p?.links).toEqual({ dashboard: "/en/admin", bookings: undefined, newBooking: undefined });
  });
});
