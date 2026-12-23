import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import { defaultSettings, type SettingKey } from "@/lib/settings/registry";

// AC-T07 (09 §7.7 v2): the Settings form's tabs, the Flags tab and its city tick boxes.

type Result = { ok: true } | { ok: false; code: string; keys?: string[] };
const actions = vi.hoisted(() => ({ saveSettingsAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true })) }));
vi.mock("@/lib/actions/admin-settings", () => actions);
const { SettingsForm } = await import("./settings-form");

const s = en.admin.set;
const show = (props: { keys?: SettingKey[]; cities?: string[]; initialTab?: string } = {}) =>
  render(
    <SettingsForm loaded={defaultSettings()} t={s} slots={en.slots} te={en.errors} cities={props.cities ?? ["Begusarai", "Patna"]} keys={props.keys} initialTab={props.initialTab} />,
  );
const save = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: s.save })));

beforeEach(() => vi.clearAllMocks());

describe("SettingsForm tabs", () => {
  it("one tab per group, Flags first; only the chosen panel shows", () => {
    show();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([s.groups.flags, s.groups.dispatch, s.groups.bookings, s.groups.contact, s.groups.partners, s.groups.referrals, s.groups.business, s.groups.quality, s.groups.sms]);
    expect(screen.getByRole("tab", { name: s.groups.flags })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: s.groups.flags })).toBeVisible();
    expect(screen.getByTestId("settings-dispatch").parentElement).not.toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: s.groups.dispatch }));
    expect(screen.getByRole("tabpanel", { name: s.groups.dispatch })).toBeVisible();
  });

  it("opens the tab named in the link (?tab=quality)", () => {
    show({ initialTab: "quality" });
    expect(screen.getByRole("tab", { name: s.groups.quality })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: s.groups.quality })).toHaveTextContent(s.keys.quality_min_rating.label);
    expect(screen.getByLabelText(new RegExp(`^${s.keys.quality_min_rating.label}`))).toHaveValue("3.8");
  });

  it("arrow keys move between tabs and wrap", () => {
    show();
    const flags = screen.getByRole("tab", { name: s.groups.flags });
    fireEvent.keyDown(flags, { key: "ArrowLeft" });
    expect(screen.getByRole("tab", { name: s.groups.sms })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: s.groups.sms })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("tab", { name: s.groups.sms }), { key: "ArrowRight" });
    expect(flags).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(flags, { key: "Enter" });
    expect(flags).toHaveAttribute("aria-selected", "true");
  });

  it("only the keys this staff member may edit, and only their groups", () => {
    show({ keys: ["maintenance_mode", "commission_percent"] });
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([s.groups.flags, s.groups.partners]);
    expect(screen.queryByLabelText(s.keys.auto_dispatch_enabled.label)).toBeNull();
  });
});

describe("Flags", () => {
  it("switches and city tick boxes are saved as changes", async () => {
    show();
    const panel = screen.getByRole("tabpanel", { name: s.groups.flags });
    fireEvent.click(within(panel).getByLabelText(s.keys.auto_dispatch_enabled.label));
    fireEvent.click(within(panel).getByLabelText("Patna"));
    fireEvent.click(within(panel).getByLabelText("Begusarai"));
    fireEvent.click(within(panel).getByLabelText("Begusarai"));
    await save();
    expect(actions.saveSettingsAction).toHaveBeenCalledWith({
      auto_dispatch_enabled: { from: true, to: false },
      customer_signups_paused_cities: { from: [], to: ["Patna"] },
    });
    expect(screen.getByRole("status")).toHaveTextContent(s.saved);
  });

  it("a paused city that is no longer a service area can still be unticked; no areas → says so", () => {
    const { unmount } = render(
      <SettingsForm loaded={{ ...defaultSettings(), customer_signups_paused_cities: ["Munger"] }} t={s} slots={en.slots} te={en.errors} cities={["Begusarai"]} />,
    );
    expect(screen.getByLabelText("Munger")).toBeChecked();
    expect(screen.getByLabelText("Begusarai")).not.toBeChecked();
    unmount();
    show({ cities: [] });
    expect(screen.getByText(s.noCities)).toBeInTheDocument();
  });

  it("a refused save opens the tab of the first highlighted setting and marks its tab", async () => {
    actions.saveSettingsAction.mockResolvedValueOnce({ ok: false, code: "VALIDATION", keys: ["unknown_key", "offer_timeout_seconds"] });
    show();
    fireEvent.click(screen.getByLabelText(s.keys.maintenance_mode.label));
    await save();
    expect(screen.getByRole("tab", { name: new RegExp(s.groups.dispatch) })).toHaveAttribute("aria-selected", "true");
    expect(within(screen.getByRole("tab", { name: new RegExp(s.groups.dispatch) })).getByTestId("tab-error")).toBeInTheDocument();
    expect(screen.getByText(s.checkFields)).toBeInTheDocument();
  });

  it("a refusal about keys outside any tab keeps the current tab", async () => {
    actions.saveSettingsAction.mockResolvedValueOnce({ ok: false, code: "VALIDATION", keys: ["unknown_key"] });
    show();
    fireEvent.click(screen.getByLabelText(s.keys.maintenance_mode.label));
    await save();
    expect(screen.getByRole("tab", { name: s.groups.flags })).toHaveAttribute("aria-selected", "true");
  });
});
