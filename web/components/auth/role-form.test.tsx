import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import en from "@/messages/en.json";

// AC-T07: while partner sign-ups are paused, the technician card is disabled and says why.

vi.mock("@/app/[locale]/login/actions", () => ({ chooseRoleAction: vi.fn(async () => ({ error: null })) }));
const { RoleForm } = await import("./role-form");
const t = en.onboarding;

describe("RoleForm", () => {
  it("both cards open by default", () => {
    render(<RoleForm t={t} locale="en" next={null} />);
    expect(screen.getByRole("button", { name: new RegExp(t.mechanicTitle) })).toBeEnabled();
    expect(screen.queryByText(t.errors.partnersPaused)).toBeNull();
  });

  it("partner sign-ups paused: the technician card is disabled with the note; customers carry on", () => {
    render(<RoleForm t={t} locale="en" next="/en/app" partnersOpen={false} />);
    const mechanic = screen.getByRole("button", { name: new RegExp(t.mechanicTitle) });
    expect(mechanic).toBeDisabled();
    expect(mechanic).toHaveAccessibleDescription(t.errors.partnersPaused);
    expect(screen.getByRole("button", { name: new RegExp(t.customerTitle) })).toBeEnabled();
  });
});
