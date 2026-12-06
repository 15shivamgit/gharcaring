import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { RatePromptCard } from "./rate-prompt-card";

// P6-T07: the home card asking about a recent visit; "Not now" hides it for that booking.

const card = (bookingId = "b1") =>
  render(<RatePromptCard bookingId={bookingId} title="How was your visit?" body="Rate Ravi for AC Repair." rateHref={`/en/app/bookings/${bookingId}/review`} rateLabel="Rate now" notNowLabel="Not now" />);

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("RatePromptCard", () => {
  it("shows the visit with Rate now → the rate page", () => {
    card();
    expect(screen.getByRole("heading", { name: "How was your visit?" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Rate now" })).toHaveAttribute("href", "/en/app/bookings/b1/review");
  });

  it("the server renders it (dismissals live on the phone)", () => {
    localStorage.setItem("gc-rate-prompt-dismissed:b1", "1");
    const html = renderToString(
      <RatePromptCard bookingId="b1" title="How was your visit?" body="Rate it." rateHref="/en/app/bookings/b1/review" rateLabel="Rate now" notNowLabel="Not now" />,
    );
    expect(html).toContain("How was your visit?");
  });

  it("Not now hides it for that booking on this phone, not for the next visit", () => {
    const view = card();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByTestId("rate-prompt")).toBeNull();
    view.unmount();
    card("b1");
    expect(screen.queryByTestId("rate-prompt")).toBeNull();
    card("b2");
    expect(screen.getByTestId("rate-prompt")).toBeInTheDocument();
  });

  it("storage blocked: still shown, and Not now still hides it for now", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    card();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByTestId("rate-prompt")).toBeNull();
  });
});
