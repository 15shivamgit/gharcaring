import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import { WeeklyScheduleForm } from "./weekly-schedule-form";
import { WorkingHoursSummary } from "./working-hours-summary";

// P9-T03 (06 §3.1): Profile → Working hours, and the staff summary.

type Result = { ok: true } | { ok: false; code: string };
const actions = vi.hoisted(() => ({ setWeeklyScheduleAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true })) }));
vi.mock("@/lib/actions/partner-app", () => actions);

const t = en.partner.schedule;
const days = [
  { weekday: 1, name: "Monday" },
  { weekday: 0, name: "Sunday" },
];
const slots = [
  { slot: "09_12" as const, label: en.slots["09_12"] },
  { slot: "15_18" as const, label: en.slots["15_18"] },
];
const show = (initialOff: string[] = []) => render(<WeeklyScheduleForm initialOff={initialOff} days={days} slots={slots} t={t} te={en.errors} />);
const day = (weekday: number) => within(screen.getByTestId(`schedule-day-${weekday}`));
const save = () => act(async () => void fireEvent.click(screen.getByTestId("schedule-save")));

beforeEach(() => vi.clearAllMocks());

describe("WeeklyScheduleForm", () => {
  it("starts from the saved off slots; a tap turns a slot off or on; Save sends the off slots", async () => {
    show(["0:09_12"]);
    expect(day(0).getByRole("button", { name: en.slots["09_12"] })).toHaveAttribute("aria-pressed", "false");
    expect(day(1).getByRole("button", { name: en.slots["15_18"] })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(day(1).getByRole("button", { name: en.slots["15_18"] }));
    fireEvent.click(day(0).getByRole("button", { name: en.slots["09_12"] }));
    expect(day(1).getByRole("button", { name: en.slots["15_18"] })).toHaveAttribute("aria-pressed", "false");
    await save();
    expect(actions.setWeeklyScheduleAction).toHaveBeenCalledWith(["1:15_18"]);
    expect(screen.getByText(t.saved)).toBeInTheDocument();
  });

  it("Day off turns the whole day off, Work all day turns it back on", () => {
    show();
    fireEvent.click(day(0).getByRole("button", { name: t.dayOff }));
    expect(day(0).getByText(t.offAllDay)).toBeInTheDocument();
    for (const s of slots) expect(day(0).getByRole("button", { name: s.label })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(day(0).getByRole("button", { name: t.workAllDay }));
    expect(day(0).queryByText(t.offAllDay)).toBeNull();
    expect(day(0).getByRole("button", { name: en.slots["09_12"] })).toHaveAttribute("aria-pressed", "true");
  });

  it("shows why a save was refused, or that it failed", async () => {
    show();
    actions.setWeeklyScheduleAction.mockResolvedValueOnce({ ok: false, code: "SCHEDULE_EMPTY" });
    await save();
    expect(screen.getByText(en.errors.SCHEDULE_EMPTY)).toBeInTheDocument();
    actions.setWeeklyScheduleAction.mockRejectedValueOnce(new Error("offline"));
    await save();
    expect(screen.getByText(t.failed)).toBeInTheDocument();
  });
});

describe("WorkingHoursSummary", () => {
  const props = { enabled: ["09_12", "12_15", "15_18"] as const, slotLabels: en.slots, locale: "en" as const, t };
  it("says every slot when nothing is off", () => {
    render(<WorkingHoursSummary off={[]} {...props} />);
    expect(screen.getByText(t.allOn)).toBeInTheDocument();
  });

  it("lists the days with slots off, Monday first", () => {
    render(<WorkingHoursSummary off={["0:09_12", "0:12_15", "0:15_18", "1:15_18"]} {...props} />);
    const items = within(screen.getByTestId("working-hours")).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([`Monday: ${en.slots["15_18"]}`, `Sunday: ${t.offAllDay}`]);
  });
});
