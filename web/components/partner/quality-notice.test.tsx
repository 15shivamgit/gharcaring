import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { QualityNotice } from "./quality-notice";

// AC-T06 (09 §6.3): the warning and the pause on partner home.

type Result = { ok: true } | { ok: false; code: string };
const actions = vi.hoisted(() => ({ acknowledgeWarningAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true })) }));
vi.mock("@/lib/actions/partner-app", () => actions);

const t = en.partner.home.quality;
type Warning = { id: string; reason: string | null; createdAt: Date };
const warning: Warning = { id: "w1", reason: "Please reach customers within the time slot.", createdAt: new Date("2026-12-09T05:00:00Z") };
const show = (props: { warning?: Warning | null; pausedUntil?: Date | null } = {}) =>
  render(<QualityNotice warning={props.warning === undefined ? warning : props.warning} pausedUntil={props.pausedUntil ?? null} locale="en" t={t} te={en.errors} />);
const understand = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: t.understand })));

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("QualityNotice", () => {
  it("shows the warning with its date; I understand acknowledges it and hides it", async () => {
    show();
    const box = screen.getByTestId("quality-warning");
    expect(box).toHaveTextContent(t.warningTitle);
    expect(box).toHaveTextContent(warning.reason!);
    expect(box).toHaveTextContent("Sent 9 Dec");
    await understand();
    expect(actions.acknowledgeWarningAction).toHaveBeenCalledWith("w1");
    expect(screen.queryByTestId("quality-warning")).toBeNull();
  });

  it("a refused or failed acknowledgement keeps the warning and says why", async () => {
    show({ warning: { ...warning, reason: null } });
    actions.acknowledgeWarningAction.mockResolvedValueOnce({ ok: false, code: "NOT_FOUND" });
    await understand();
    expect(screen.getByText(en.errors.NOT_FOUND)).toBeInTheDocument();
    actions.acknowledgeWarningAction.mockResolvedValueOnce({ ok: false, code: "SOMETHING_NEW" });
    await understand();
    expect(screen.getByText(en.errors.generic)).toBeInTheDocument();
    actions.acknowledgeWarningAction.mockRejectedValueOnce(new Error("down"));
    await understand();
    expect(screen.getByText(en.errors.generic)).toBeInTheDocument();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    actions.acknowledgeWarningAction.mockRejectedValueOnce(new Error("offline"));
    await understand();
    expect(screen.getByText(en.errors.network)).toBeInTheDocument();
    expect(screen.getByTestId("quality-warning")).toBeInTheDocument();
  });

  it("a pause says until when; nothing at all when there is neither", () => {
    const { unmount } = show({ warning: null, pausedUntil: new Date("2026-12-11T06:30:00Z") });
    expect(screen.getByTestId("quality-paused")).toHaveTextContent("You won't get new job offers until 11 Dec");
    expect(screen.queryByTestId("quality-warning")).toBeNull();
    unmount();
    const { container } = show({ warning: null });
    expect(container).toBeEmptyDOMElement();
  });
});
