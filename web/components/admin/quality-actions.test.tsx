import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { QualityActions } from "./quality-actions";

// AC-T06 (09 §6.3): Warn / Pause / End pause on the partner page.

type Result = { ok: true } | { ok: false; code: string };
const actions = vi.hoisted(() => ({
  warnPartnerAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true })),
  pausePartnerAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true })),
  endPausePartnerAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true })),
}));
vi.mock("@/lib/actions/admin-partners", () => actions);

const t = en.admin.quality;
const show = (pausedUntil: Date | null = null) =>
  render(<QualityActions mechanicId="m1" name="Suresh Paswan" pausedUntil={pausedUntil} locale="en" t={t} te={en.errors} />);
const click = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const dialog = () => screen.getByRole("dialog");

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("QualityActions", () => {
  it("a warning needs a reason of 5+ characters, then goes with the trimmed text", async () => {
    show();
    expect(screen.getByTestId("pause-state")).toHaveTextContent(t.notPaused);
    await click(t.warn);
    expect(dialog()).toHaveTextContent("Suresh Paswan sees this note");
    await click(t.warnConfirm);
    expect(screen.getByText(t.reasonNeeded)).toBeInTheDocument();
    expect(actions.warnPartnerAction).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(t.warnLabel), { target: { value: "  Please call customers before you leave.  " } });
    expect(screen.queryByText(t.reasonNeeded)).toBeNull();
    await click(t.warnConfirm);
    expect(actions.warnPartnerAction).toHaveBeenCalledWith("m1", "Please call customers before you leave.");
    expect(screen.getByRole("status")).toHaveTextContent(t.doneWarned);
  });

  it("pause: one day by default, another length can be picked; errors show their text", async () => {
    show();
    await click(t.pause);
    expect(screen.getByRole("radio", { name: t.lengths["1d"] })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: t.lengths["3d"] }));
    fireEvent.change(screen.getByLabelText(t.reasonLabel), { target: { value: "Dropped three jobs this week" } });
    actions.pausePartnerAction.mockResolvedValueOnce({ ok: false, code: "NOT_ALLOWED" });
    await click(t.pauseConfirm);
    expect(actions.pausePartnerAction).toHaveBeenCalledWith("m1", "3d", "Dropped three jobs this week");
    expect(screen.getByText(en.errors.NOT_ALLOWED)).toBeInTheDocument();
    await click(t.pauseConfirm);
    expect(screen.getByRole("status")).toHaveTextContent(t.donePaused);
  });

  it("while paused: says until when and offers End pause instead of Pause", async () => {
    show(new Date("2026-12-11T06:30:00Z"));
    expect(screen.getByTestId("pause-state")).toHaveTextContent("Paused from new offers until 11 Dec");
    expect(screen.queryByRole("button", { name: t.pause })).toBeNull();
    await click(t.endPause);
    expect(dialog()).toHaveTextContent("Suresh Paswan can get job offers again");
    await click(t.endPauseConfirm);
    expect(actions.endPausePartnerAction).toHaveBeenCalledWith("m1");
    expect(screen.getByRole("status")).toHaveTextContent(t.doneUnpaused);
  });

  it("closing a sheet keeps nothing; a thrown call offline says so", async () => {
    show();
    await click(t.warn);
    fireEvent.change(screen.getByLabelText(t.warnLabel), { target: { value: "Late again today" } });
    await click(t.close);
    await click(t.warn);
    expect(screen.getByLabelText(t.warnLabel)).toHaveValue("");
    fireEvent.change(screen.getByLabelText(t.warnLabel), { target: { value: "Late again today" } });
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    actions.warnPartnerAction.mockRejectedValueOnce(new Error("offline"));
    await click(t.warnConfirm);
    expect(screen.getByText(en.errors.network)).toBeInTheDocument();
  });
});
