import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import type { StaffRole } from "@/lib/db/schema/enums";

// AC-T01 (09 §3): the sidebar lists only the menus a role can open; <Can> hides buttons.

const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
const { AdminNav } = await import("./admin-nav");
const { Can } = await import("./can");

const as = (role: StaffRole, cities: string[] = []) =>
  auth.getSession.mockResolvedValue({ actor: { userId: "u1", role: "admin", staff: { role, cities, permissions: ROLE_PERMISSIONS[role] } } });

const labels = () => within(screen.getByTestId("admin-nav")).getAllByRole("listitem").map((li) => li.textContent?.replace(en.common.comingSoon, "").trim());

beforeEach(() => auth.getSession.mockReset());

describe("AdminNav", () => {
  it("the owner sees every menu; links for what is built, 'coming soon' for the rest", async () => {
    as("super_admin");
    render(await AdminNav({ t: en, locale: "en" }));
    expect(labels()).toEqual([
      en.admin.dashboard,
      en.admin.bookings,
      en.admin.partners,
      en.admin.customers,
      en.admin.services,
      en.admin.stores,
      en.admin.website,
      en.admin.communication,
      en.admin.staff,
      en.admin.settings,
    ]);
    expect(screen.getByRole("link", { name: en.admin.settings })).toHaveAttribute("href", "/en/admin/settings");
    expect(screen.queryByRole("link", { name: en.admin.staff })).toBeNull();
  });

  it("an ops agent: no Services, Stores, Settings or Staff", async () => {
    as("ops_agent", ["Begusarai"]);
    render(await AdminNav({ t: en, locale: "hi" }));
    expect(labels()).toEqual([en.admin.dashboard, en.admin.bookings, en.admin.partners, en.admin.customers]);
    expect(screen.getByRole("link", { name: en.admin.bookings })).toHaveAttribute("href", "/hi/admin/bookings");
  });

  it("a content editor: only Dashboard, Website and Communication", async () => {
    as("content_editor");
    render(await AdminNav({ t: en, locale: "en" }));
    expect(labels()).toEqual([en.admin.dashboard, en.admin.website, en.admin.communication]);
  });

  it("signed out: nothing", async () => {
    auth.getSession.mockResolvedValue(null);
    render(await AdminNav({ t: en, locale: "en" }));
    expect(within(screen.getByTestId("admin-nav")).queryAllByRole("listitem")).toHaveLength(0);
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
