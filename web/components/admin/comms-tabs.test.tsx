import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import type { Actor } from "@/lib/auth/actor";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import type { StaffRole } from "@/lib/db/schema/enums";
import { CommsTabs } from "./comms-tabs";

// AC-T08 (09 §6.6): the Communication tabs, by permission.

const t = en.admin.comms;
const staff = (role: StaffRole): Actor => ({ userId: "u1", role: "admin", staff: { role, cities: [], permissions: [...ROLE_PERMISSIONS[role]] } });
const names = () => screen.getAllByRole("link").map((a) => a.textContent);

describe("CommsTabs", () => {
  it("an ops manager sees all three, the current one marked", () => {
    render(<CommsTabs actor={staff("ops_manager")} base="/en/admin/communication" current="sms" t={t} />);
    expect(names()).toEqual([t.tabs.notifications, t.tabs.sms, t.tabs.broadcasts]);
    expect(screen.getByRole("link", { name: t.tabs.sms })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: t.tabs.broadcasts })).toHaveAttribute("href", "/en/admin/communication/broadcasts");
    expect(screen.getByRole("link", { name: t.tabs.notifications })).not.toHaveAttribute("aria-current");
  });

  it("a content editor has no broadcasts", () => {
    render(<CommsTabs actor={staff("content_editor")} base="/en/admin/communication" current="notifications" t={t} />);
    expect(names()).toEqual([t.tabs.notifications, t.tabs.sms]);
  });
});
