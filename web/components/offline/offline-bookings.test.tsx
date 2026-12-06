import { beforeEach, describe, expect, it } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import { rememberBookings, type BookingSnapshot } from "@/lib/offline/bookings";
import { saveStartCode } from "@/lib/booking/start-codes";
import { OfflineBookings, RECENT_MAX, type OfflineText } from "./offline-bookings";

// P6-T08 (ADR-031): what the offline page shows from the phone's copy.

const text = (m: typeof en): OfflineText => ({
  offline: m.offline,
  status: m.status,
  slots: m.slots,
  codeLabel: m.book.detailCode,
  otpTitle: m.bookings.otpTitle,
  otpHelp: m.bookings.otpHelp,
  call: m.bookings.mechanicCall,
  callLabel: m.bookings.mechanicCallLabel,
});
const DETAIL = { address: "Ward 12, Vishnupur, Begusarai 851101", mechanicName: "Raju Sharma", mechanicPhone: "+919876543210" };

function booking(id: string, over: Partial<BookingSnapshot> = {}): BookingSnapshot {
  return { id, code: `GC2612-0000${id}`, nameEn: "AC Repair", nameHi: "एसी रिपेयर", status: "assigned", scheduledDate: "2026-12-07", timeSlot: "12_15", ...over };
}

const show = (locale: "en" | "hi" = "en") => render(<OfflineBookings locale={locale} t={text(locale === "hi" ? (hi as typeof en) : en)} />);

beforeEach(() => localStorage.clear());

describe("OfflineBookings", () => {
  it("nothing kept: nothing shown, and nothing in the server HTML", () => {
    rememberBookings("u1", [booking("1")]);
    expect(renderToString(<OfflineBookings locale="en" t={text(en)} />)).toBe("");
    localStorage.clear();
    const { container } = show();
    expect(container).toBeEmptyDOMElement();
  });

  it("an active booking: service, code, status, when, address, technician with Call, and its start code", () => {
    rememberBookings("u1", [booking("1", { detail: DETAIL })]);
    saveStartCode({ bookingId: "1", bookingCode: "GC2612-00001", service: "AC Repair", code: "4821" });
    show();
    const card = screen.getByTestId("offline-booking");
    expect(screen.getByRole("heading", { name: "Active bookings" })).toBeInTheDocument();
    expect(card).toHaveTextContent("AC Repair");
    expect(card).toHaveTextContent("Booking ID: GC2612-00001");
    expect(card).toHaveTextContent("Assigned");
    expect(card).toHaveTextContent("Mon, 7 Dec · 12 – 3 PM");
    expect(card).toHaveTextContent(DETAIL.address);
    expect(within(card).getByRole("link", { name: "Call Raju Sharma" })).toHaveAttribute("href", "tel:+919876543210");
    expect(within(card).getByTestId("start-otp")).toHaveTextContent("4821");
    expect(screen.queryByTestId("offline-start-codes")).toBeNull();
    expect(screen.getByText(/^Saved on this phone .+\. It may have changed since\.$/)).toBeInTheDocument();
  });

  it("soonest first; no detail or no number shows less; Hindi names and labels", () => {
    rememberBookings("u1", [
      booking("late", { scheduledDate: "2026-12-08", timeSlot: "09_12" }),
      booking("soon", { scheduledDate: "2026-12-07", timeSlot: "18_20", detail: { ...DETAIL, mechanicPhone: null } }),
      booking("first", { scheduledDate: "2026-12-07", timeSlot: "09_12", detail: { ...DETAIL, mechanicName: null } }),
    ]);
    show("hi");
    const cards = screen.getAllByTestId("offline-booking");
    expect(cards.map((c) => c.textContent)).toEqual([expect.stringContaining("GC2612-0000first"), expect.stringContaining("GC2612-0000soon"), expect.stringContaining("GC2612-0000late")]);
    expect(cards[0]).toHaveTextContent("एसी रिपेयर");
    expect(cards[0]).toHaveTextContent(DETAIL.address);
    expect(within(cards[0]!).queryByText("Raju Sharma")).toBeNull();
    expect(cards[1]).toHaveTextContent("Raju Sharma");
    expect(within(cards[1]!).queryByRole("link")).toBeNull();
    expect(cards[2]).not.toHaveTextContent(DETAIL.address);
    expect(screen.getByRole("heading", { name: hi.offline.activeTitle })).toBeInTheDocument();
  });

  it("finished bookings: the latest five by date, with their status", () => {
    const done = Array.from({ length: RECENT_MAX + 1 }, (_, i) => booking(`d${i}`, { status: i % 2 ? "cancelled" : "completed", scheduledDate: `2026-11-0${i + 1}` }));
    rememberBookings("u1", done);
    show();
    expect(screen.queryByTestId("offline-booking")).toBeNull();
    const rows = screen.getAllByTestId("offline-recent");
    expect(rows).toHaveLength(RECENT_MAX);
    expect(rows[0]).toHaveTextContent("Fri, 6 Nov");
    expect(rows[0]).toHaveTextContent("Cancelled");
    expect(rows[1]).toHaveTextContent("Completed");
    expect(screen.getByRole("heading", { name: "Recent bookings" })).toBeInTheDocument();
  });

  it("a start code with no active saved booking is shown on its own (P3-T11), without a saved time", () => {
    saveStartCode({ bookingId: "x", bookingCode: "GC2612-00009", service: "Fridge Repair", code: "1357" });
    show();
    const codes = screen.getByTestId("offline-start-codes");
    expect(codes).toHaveTextContent("Fridge Repair · Booking GC2612-00009");
    expect(within(codes).getByTestId("start-otp")).toHaveTextContent("1357");
    expect(codes).toHaveTextContent(en.offline.startCodeSaved);
    expect(screen.queryByText(/It may have changed since/)).toBeNull();
  });

  it("follows the phone's storage when another tab changes it", () => {
    show();
    expect(screen.queryByTestId("offline-saved")).toBeNull();
    rememberBookings("u1", [booking("1")]);
    act(() => void window.dispatchEvent(new StorageEvent("storage")));
    expect(screen.getByTestId("offline-booking")).toBeInTheDocument();
  });
});
