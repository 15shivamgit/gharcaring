import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import type { StaffRole } from "@/lib/db/schema/enums";

// AC-T01 (09 §3): the sidebar lists only the menus a role can open; <Can> hides buttons.

const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
const leads = vi.hoisted(() => ({ countLeadsNeedingAttention: vi.fn() }));
vi.mock("@/lib/data/admin-leads", () => leads);
const dispatch = vi.hoisted(() => ({ countDispatchQueue: vi.fn() }));
vi.mock("@/lib/data/admin-dispatch", () => dispatch);
const complaints = vi.hoisted(() => ({ countOpenComplaints: vi.fn() }));
vi.mock("@/lib/data/complaints", () => complaints);
const warranty = vi.hoisted(() => ({ countWaitingRevisits: vi.fn() }));
vi.mock("@/lib/data/warranty", () => warranty);
const { AdminNav } = await import("./admin-nav");
const { Can } = await import("./can");

const as = (role: StaffRole, cities: string[] = []) =>
  auth.getSession.mockResolvedValue({ actor: { userId: "u1", role: "admin", staff: { role, cities, permissions: ROLE_PERMISSIONS[role] } } });

const labels = () => within(screen.getByTestId("admin-nav")).getAllByRole("listitem").map((li) => li.textContent?.trim());

beforeEach(() => {
  auth.getSession.mockReset();
  leads.countLeadsNeedingAttention.mockReset().mockResolvedValue(0);
  dispatch.countDispatchQueue.mockReset().mockResolvedValue({ unassigned: 0, offering: 0, atRisk: 0, needsAttention: 0 });
  complaints.countOpenComplaints.mockReset().mockResolvedValue(0);
  warranty.countWaitingRevisits.mockReset().mockResolvedValue(0);
});

describe("AdminNav", () => {
  it("the owner sees every menu, each a link", async () => {
    as("super_admin");
    render(await AdminNav({ t: en, locale: "en" }));
    expect(labels()).toEqual([
      en.admin.dashboard,
      en.admin.bookings,
      en.admin.dispatch,
      en.admin.liveMap,
      en.admin.revisits,
      en.admin.partners,
      en.admin.qualityNav,
      en.admin.customers,
      en.admin.complaints,
      en.admin.leads,
      en.admin.subscribers,
      en.admin.payments,
      en.admin.payouts,
      en.admin.services,
      en.admin.couponsNav,
      en.admin.plansNav,
      en.admin.stores,
      en.admin.areas,
      en.admin.website,
      en.admin.communication,
      en.admin.reports,
      en.admin.staff,
      en.admin.settings,
      en.admin.auditLog,
      en.admin.privacyRequests,
      en.admin.health,
    ]);
    expect(screen.getByRole("link", { name: en.admin.settings })).toHaveAttribute("href", "/en/admin/settings");
    // AC-T16: the System pages.
    expect(screen.getByRole("link", { name: en.admin.auditLog })).toHaveAttribute("href", "/en/admin/audit");
    expect(screen.getByRole("link", { name: en.admin.privacyRequests })).toHaveAttribute("href", "/en/admin/privacy");
    expect(screen.getByRole("link", { name: en.admin.health })).toHaveAttribute("href", "/en/admin/health");
    // P8-T14: Reports opens the funnel.
    expect(screen.getByRole("link", { name: en.admin.reports })).toHaveAttribute("href", "/en/admin/reports/funnel");
    // AC-T17: Staff & roles.
    expect(screen.getByRole("link", { name: en.admin.staff })).toHaveAttribute("href", "/en/admin/staff");
    expect(screen.getAllByRole("link")).toHaveLength(labels().length);
    expect(screen.getByRole("link", { name: en.admin.areas })).toHaveAttribute("href", "/en/admin/areas");
  });

  it("an ops agent: no Services, Stores, Settings or Staff", async () => {
    as("ops_agent", ["Begusarai"]);
    render(await AdminNav({ t: en, locale: "hi" }));
    expect(labels()).toEqual([
      en.admin.dashboard,
      en.admin.bookings,
      en.admin.dispatch,
      en.admin.liveMap,
      en.admin.revisits,
      en.admin.partners,
      en.admin.qualityNav,
      en.admin.customers,
      en.admin.complaints,
      en.admin.leads,
      en.admin.reports,
    ]);
    expect(screen.getByRole("link", { name: en.admin.bookings })).toHaveAttribute("href", "/hi/admin/bookings");
    expect(screen.queryByTestId("leads-badge")).toBeNull();
    expect(screen.queryByTestId("dispatch-badge")).toBeNull();
    expect(screen.queryByTestId("complaints-badge")).toBeNull();
    expect(screen.queryByTestId("revisits-badge")).toBeNull();
  });

  it("Warranty re-visits shows the ones waiting for staff (P8-T13)", async () => {
    as("ops_agent", ["Begusarai"]);
    warranty.countWaitingRevisits.mockResolvedValue(4);
    render(await AdminNav({ t: en, locale: "en" }));
    const link = screen.getByRole("link", { name: /^Warranty re-visits/ });
    expect(link).toHaveAttribute("href", "/en/admin/revisits");
    expect(within(link).getByTestId("revisits-badge")).toHaveTextContent("4");
    expect(link).toHaveTextContent("4 re-visits to review");
  });

  it("Complaints shows the open ones (P8-T03)", async () => {
    as("ops_agent", ["Begusarai"]);
    complaints.countOpenComplaints.mockResolvedValue(2);
    render(await AdminNav({ t: en, locale: "en" }));
    const link = screen.getByRole("link", { name: /^Complaints/ });
    expect(link).toHaveAttribute("href", "/en/admin/complaints");
    expect(within(link).getByTestId("complaints-badge")).toHaveTextContent("2");
    expect(link).toHaveTextContent("2 open complaints");
  });

  it("Leads shows how many need attention (AC-T23)", async () => {
    as("ops_manager");
    leads.countLeadsNeedingAttention.mockResolvedValue(3);
    render(await AdminNav({ t: en, locale: "en" }));
    const link = screen.getByRole("link", { name: /^Leads/ });
    expect(link).toHaveAttribute("href", "/en/admin/leads");
    expect(within(link).getByTestId("leads-badge")).toHaveTextContent("3");
    expect(link).toHaveTextContent("3 need attention");
    // An ops manager reads the audit log (own cities) but not privacy requests or health (AC-T16).
    expect(screen.getByRole("link", { name: en.admin.auditLog })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.admin.couponsNav })).toHaveAttribute("href", "/en/admin/coupons"); // P9-T01
    expect(screen.getByRole("link", { name: en.admin.plansNav })).toHaveAttribute("href", "/en/admin/plans"); // P9-T07
    expect(screen.queryByRole("link", { name: en.admin.privacyRequests })).toBeNull();
    expect(screen.queryByRole("link", { name: en.admin.health })).toBeNull();
  });

  it("Dispatch shows the queue's Unassigned + At risk (AC-T04)", async () => {
    as("ops_agent", ["Begusarai"]);
    dispatch.countDispatchQueue.mockResolvedValue({ unassigned: 2, offering: 4, atRisk: 1, needsAttention: 1 });
    render(await AdminNav({ t: en, locale: "en" }));
    const link = screen.getByRole("link", { name: /^Dispatch/ });
    expect(link).toHaveAttribute("href", "/en/admin/dispatch");
    expect(screen.getByRole("link", { name: en.admin.liveMap })).toHaveAttribute("href", "/en/admin/live-map");
    expect(within(link).getByTestId("dispatch-badge")).toHaveTextContent("3");
    expect(link).toHaveTextContent("3 bookings need action");
  });

  it("finance: Payments and Payouts with bookings, partners and customers (P7-T06, AC-T15)", async () => {
    as("finance");
    render(await AdminNav({ t: en, locale: "en" }));
    expect(labels()).toEqual([
      en.admin.dashboard,
      en.admin.bookings,
      en.admin.revisits,
      en.admin.partners,
      en.admin.qualityNav,
      en.admin.customers,
      en.admin.payments,
      en.admin.payouts,
      en.admin.reports,
    ]);
    expect(screen.getByRole("link", { name: en.admin.payments })).toHaveAttribute("href", "/en/admin/payments");
    expect(screen.getByRole("link", { name: en.admin.payouts })).toHaveAttribute("href", "/en/admin/payouts");
  });

  it("a content editor: only Dashboard, Website, Communication and Reports", async () => {
    as("content_editor");
    render(await AdminNav({ t: en, locale: "en" }));
    expect(labels()).toEqual([en.admin.dashboard, en.admin.website, en.admin.communication, en.admin.reports]);
    // Website opens with the media library (AC-T09).
    expect(screen.getByRole("link", { name: en.admin.website })).toHaveAttribute("href", "/en/admin/website");
  });

  it("signed out: nothing", async () => {
    auth.getSession.mockResolvedValue(null);
    render(await AdminNav({ t: en, locale: "en" }));
    expect(within(screen.getByTestId("admin-nav")).queryAllByRole("listitem")).toHaveLength(0);
    expect(leads.countLeadsNeedingAttention).not.toHaveBeenCalled();
    expect(dispatch.countDispatchQueue).not.toHaveBeenCalled();
    expect(complaints.countOpenComplaints).not.toHaveBeenCalled();
    expect(warranty.countWaitingRevisits).not.toHaveBeenCalled();
  });
});

describe("Can", () => {
  it("shows its children only with the permission, and in the city when one is given", async () => {
    as("ops_agent", ["Begusarai"]);
    expect(await Can({ permission: "booking.create_assisted", children: "New" })).not.toBeNull();
    expect(await Can({ permission: "catalog.edit", children: "Edit" })).toBeNull();
    expect(await Can({ permission: "booking.assign", city: "Patna", children: "Assign" })).toBeNull();
    auth.getSession.mockResolvedValue(null);
    expect(await Can({ permission: "dashboard.view", children: "x" })).toBeNull();
  });
});
