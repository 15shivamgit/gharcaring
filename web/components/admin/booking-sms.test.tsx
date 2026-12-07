import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { BookingSms } from "./booking-sms";

// P6-T10: "Send SMS again" on the staff booking page.

const actions = vi.hoisted(() => ({ adminResendSmsAction: vi.fn(async (..._args: unknown[]) => ({ ok: true }) as { ok: true } | { ok: false; code: string }) }));
vi.mock("@/lib/actions/admin-bookings", () => actions);

const s = en.admin.sms;
const send = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: s.send })));

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("BookingSms", () => {
  it("nothing for a booking with no SMS to send (cancelled)", () => {
    const { container } = render(<BookingSms bookingId="b1" templates={[]} ready={["booking_confirmed"]} t={s} te={en.errors} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("says SMS isn't set up when none of its messages can go", () => {
    render(<BookingSms bookingId="b1" templates={["booking_confirmed"]} ready={[]} t={s} te={en.errors} />);
    expect(screen.getByText(s.notReady)).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("lists the messages that fit and can go; sends the one picked", async () => {
    render(
      <BookingSms bookingId="b1" templates={["booking_confirmed", "technician_assigned", "on_the_way"]} ready={["booking_confirmed", "technician_assigned"]} t={s} te={en.errors} />,
    );
    const select = screen.getByLabelText(s.pick);
    expect([...select.querySelectorAll("option")].map((o) => o.textContent)).toEqual([s.templates.booking_confirmed, s.templates.technician_assigned]);
    fireEvent.change(select, { target: { value: "technician_assigned" } });
    await send();
    expect(actions.adminResendSmsAction).toHaveBeenCalledWith("b1", "technician_assigned");
    expect(screen.getByRole("status")).toHaveTextContent(s.queued);
  });

  it("a double tap sends once", async () => {
    let finish: (v: { ok: true }) => void = () => {};
    actions.adminResendSmsAction.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    render(<BookingSms bookingId="b1" templates={["booking_confirmed"]} ready={["booking_confirmed"]} t={s} te={en.errors} />);
    const button = screen.getByRole("button", { name: s.send });
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(actions.adminResendSmsAction).toHaveBeenCalledTimes(1);
    await act(async () => finish({ ok: true }));
    expect(screen.getByRole("status")).toHaveTextContent(s.queued);
  });

  it("shows the service's refusal, and a network problem", async () => {
    actions.adminResendSmsAction.mockResolvedValueOnce({ ok: false, code: "SMS_RECENTLY_SENT" });
    render(<BookingSms bookingId="b1" templates={["booking_confirmed"]} ready={["booking_confirmed"]} t={s} te={en.errors} />);
    await send();
    expect(screen.getByText(en.errors.SMS_RECENTLY_SENT)).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();

    actions.adminResendSmsAction.mockResolvedValueOnce({ ok: false, code: "SOMETHING_ELSE" });
    await send();
    expect(screen.getByText(en.errors.generic)).toBeInTheDocument();

    actions.adminResendSmsAction.mockRejectedValueOnce(new Error("offline"));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    await send();
    expect(screen.getByText(en.errors.network)).toBeInTheDocument();

    actions.adminResendSmsAction.mockRejectedValueOnce(new Error("server"));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    await send();
    expect(screen.getByText(en.errors.generic)).toBeInTheDocument();
  });
});
