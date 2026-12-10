import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import type { QueuePick } from "@/lib/bookings/dispatch-queue";
import { DispatchPick } from "./dispatch-pick";

// AC-T04 (09 §6.1): "Offer to…" on a dispatch queue card.

type Result = { ok: true } | { ok: false; code: string };
const actions = vi.hoisted(() => ({
  adminOfferAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true })),
  adminAssignAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true })),
}));
vi.mock("@/lib/actions/admin-bookings", () => actions);

const dq = en.admin.dq;
const picks: QueuePick[] = [
  { id: "m1", name: "Suresh Paswan", inHouse: false, online: true, distanceM: 1200, canOffer: true, pausedUntil: null },
  { id: "m2", name: "Mahesh Ram", inHouse: true, online: false, distanceM: 450, canOffer: false, pausedUntil: null },
  { id: "m3", name: null, inHouse: false, online: false, distanceM: null, canOffer: false, pausedUntil: null },
];
const show = (list = picks) => render(<DispatchPick bookingId="b1" code="GC2612-00041" picks={list} locale="en" t={dq} te={en.errors} />);

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("DispatchPick", () => {
  it("lists each technician with online state, distance and in-house; Offer only where an offer is possible", () => {
    show();
    const rows = screen.getAllByTestId("dispatch-pick");
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining("Suresh PaswanOnline1.2 km away"),
      expect.stringContaining("Mahesh RamOffline450 m awayIn-house"),
      expect.stringContaining("—OfflineDistance unknown"),
    ]);
    expect(screen.getAllByRole("button", { name: /^Offer / })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /^Assign / })).toHaveLength(3);
  });

  it("a paused technician says until when and has only Assign", () => {
    show([{ id: "m4", name: "Ravi Das", inHouse: false, online: true, distanceM: 800, canOffer: false, pausedUntil: new Date("2026-12-10T12:30:00Z") }]);
    expect(screen.getByTestId("pick-paused")).toHaveTextContent("Paused until 10 Dec");
    expect(screen.queryByRole("button", { name: /^Offer / })).toBeNull();
    expect(screen.getByRole("button", { name: /^Assign / })).toBeInTheDocument();
  });

  it("Offer and Assign call their actions with the booking and the technician", async () => {
    show();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Offer GC2612-00041 to Suresh Paswan" })));
    expect(actions.adminOfferAction).toHaveBeenCalledWith("b1", "m1");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Assign GC2612-00041 to Mahesh Ram" })));
    expect(actions.adminAssignAction).toHaveBeenCalledWith("b1", "m2", "");
    expect(screen.queryByText(en.errors.generic)).toBeNull();
  });

  it("shows the service's refusal in words", async () => {
    actions.adminOfferAction.mockResolvedValueOnce({ ok: false, code: "MECHANIC_UNAVAILABLE" });
    show();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: /^Offer / })));
    expect(screen.getByText(en.errors.MECHANIC_UNAVAILABLE)).toBeInTheDocument();
  });

  it("buttons wait while one runs", async () => {
    let finish: (v: Result) => void = () => {};
    actions.adminAssignAction.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    show();
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Assign GC2612-00041 to Suresh Paswan" })));
    expect(screen.getByRole("button", { name: "Assign GC2612-00041 to Mahesh Ram" })).toBeDisabled();
    expect(screen.getByRole("list")).toHaveAttribute("aria-busy", "true");
    await act(async () => finish({ ok: true }));
    expect(screen.getByRole("button", { name: "Assign GC2612-00041 to Mahesh Ram" })).toBeEnabled();
  });

  it("nobody eligible: says so", () => {
    show([]);
    expect(screen.getByText(dq.noPicks)).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
