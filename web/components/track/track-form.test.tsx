import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import type { PublicTracking } from "@/lib/tracking/public";
import { etaText, TrackForm, TrackFormFromLink } from "./track-form";

// P6-T11: the public track form and its answer.

type Result = { ok: true; booking: PublicTracking } | { ok: false; code: string };
const actions = vi.hoisted(() => ({ trackBookingAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: false, code: "NOT_FOUND" })) }));
vi.mock("@/lib/actions/track", () => actions);
const nav = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => nav.params }));

const t = en.track;
const props = { locale: "en" as const, t, status: en.status, slots: en.slots };
const BOOKING: PublicTracking = { code: "GC2612-00042", status: "on_the_way", date: "2026-12-08", slot: "12_15", technician: "Raju", eta: { kind: "band", from: 15, to: 20 } };

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: t.submit })));

beforeEach(() => {
  vi.clearAllMocks();
  actions.trackBookingAction.mockReset().mockResolvedValue({ ok: false, code: "NOT_FOUND" });
  nav.params = new URLSearchParams();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("TrackForm", () => {
  it("the ID from the SMS link is filled in; the phone number is not in the form's URL", () => {
    nav.params = new URLSearchParams("code=gc2612-00042");
    render(<TrackFormFromLink {...props} />);
    expect(screen.getByLabelText(t.codeLabel)).toHaveValue("GC2612-00042");
    const phone = screen.getByLabelText(t.phoneLabel);
    expect(phone).not.toHaveAttribute("name");
    expect(phone).toHaveValue("");
  });

  it("without a link the ID is empty; typing upper-cases it and keeps only phone characters", () => {
    render(<TrackFormFromLink {...props} />);
    type(t.codeLabel, "gc2612-00042");
    expect(screen.getByLabelText(t.codeLabel)).toHaveValue("GC2612-00042");
    type(t.phoneLabel, "98765 abc43210");
    expect(screen.getByLabelText(t.phoneLabel)).toHaveValue("98765 43210");
  });

  it("the answer: status, day + slot, first name, ETA band; Check again asks once more", async () => {
    actions.trackBookingAction.mockResolvedValue({ ok: true, booking: BOOKING });
    render(<TrackForm {...props} initialCode="GC2612-00042" />);
    type(t.phoneLabel, "9876543210");
    await submit();
    expect(actions.trackBookingAction).toHaveBeenCalledWith("GC2612-00042", "9876543210");
    const result = screen.getByTestId("track-result");
    expect(result).toHaveTextContent("Booking ID: GC2612-00042");
    expect(screen.getByTestId("track-status")).toHaveTextContent("On the way");
    expect(result).toHaveTextContent("12 – 3 PM");
    expect(screen.getByTestId("track-technician")).toHaveTextContent("Raju");
    expect(screen.getByTestId("track-eta")).toHaveTextContent("about 15–20 min");
    expect(screen.getByRole("link", { name: t.loginHint })).toHaveAttribute("href", "/en/login");

    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.refresh })));
    expect(actions.trackBookingAction).toHaveBeenCalledTimes(2);
  });

  it("no technician yet and no ETA", async () => {
    actions.trackBookingAction.mockResolvedValue({ ok: true, booking: { ...BOOKING, status: "pending", technician: null, eta: null } });
    render(<TrackForm {...props} initialCode="GC2612-00042" />);
    await submit();
    expect(screen.getByTestId("track-technician")).toHaveTextContent(t.noTechnician);
    expect(screen.queryByTestId("track-eta")).toBeNull();
  });

  it("one generic message for a wrong pair; the field at fault for a bad ID or phone; too many tries", async () => {
    render(<TrackForm {...props} initialCode="" />);
    await submit();
    expect(screen.getByText(t.errors.NOT_FOUND)).toBeInTheDocument();

    actions.trackBookingAction.mockResolvedValueOnce({ ok: false, code: "INVALID_CODE" });
    await submit();
    expect(screen.getByText(t.errors.INVALID_CODE)).toBeInTheDocument();
    expect(screen.getByLabelText(t.codeLabel)).toHaveAttribute("aria-invalid", "true");

    actions.trackBookingAction.mockResolvedValueOnce({ ok: false, code: "INVALID_PHONE" });
    await submit();
    expect(screen.getByLabelText(t.phoneLabel)).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText(t.codeLabel)).not.toHaveAttribute("aria-invalid");

    actions.trackBookingAction.mockResolvedValueOnce({ ok: false, code: "RATE_LIMITED" });
    await submit();
    expect(screen.getByText(t.errors.RATE_LIMITED)).toBeInTheDocument();
  });

  it("a failed request: offline or not", async () => {
    render(<TrackForm {...props} initialCode="" />);
    actions.trackBookingAction.mockRejectedValueOnce(new Error("offline"));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    await submit();
    expect(screen.getByText(t.errors.network)).toBeInTheDocument();
    actions.trackBookingAction.mockRejectedValueOnce(new Error("server"));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    await submit();
    expect(screen.getByText(t.errors.UNAVAILABLE)).toBeInTheDocument();
  });

  it("a refresh that fails keeps the last answer and says why; a double tap asks once", async () => {
    actions.trackBookingAction.mockResolvedValueOnce({ ok: true, booking: BOOKING });
    render(<TrackForm {...props} initialCode="GC2612-00042" />);
    await submit();
    actions.trackBookingAction.mockRejectedValueOnce(new Error("server"));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.refresh })));
    expect(screen.getByTestId("track-result")).toHaveTextContent(t.errors.UNAVAILABLE);

    let finish: (r: Result) => void = () => {};
    actions.trackBookingAction.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const button = screen.getByRole("button", { name: t.refresh });
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(actions.trackBookingAction).toHaveBeenCalledTimes(3);
    await act(async () => finish({ ok: true, booking: BOOKING }));
  });
});

it("etaText", () => {
  expect(etaText({ kind: "soon" }, t)).toBe(t.etaSoon);
  expect(etaText({ kind: "long" }, t)).toBe(t.etaLong);
  expect(etaText({ kind: "band", from: 5, to: 10 }, t)).toBe("Your technician is arriving in about 5–10 min");
});
