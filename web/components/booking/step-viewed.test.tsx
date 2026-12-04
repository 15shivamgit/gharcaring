import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";

vi.mock("@/lib/analytics/track", () => ({ track: vi.fn() }));
const { track } = await import("@/lib/analytics/track");
const { StepViewed, WizardExitTracker } = await import("./step-viewed");

const abandoned = () => vi.mocked(track).mock.calls.filter(([event]) => event === "booking_abandoned").map(([, props]) => props);

describe("WizardExitTracker (P2-T15)", () => {
  afterEach(() => {
    sessionStorage.clear();
    vi.mocked(track).mockClear();
  });

  it("closing the page mid-wizard sends abandoned/closed once", () => {
    window.history.replaceState(null, "", "/en/app/book/ac-repair");
    render(
      <>
        <WizardExitTracker />
        <StepViewed step={2} service="ac-repair" />
      </>,
    );
    window.dispatchEvent(new Event("pagehide"));
    window.dispatchEvent(new Event("pagehide"));
    expect(abandoned()).toEqual([expect.objectContaining({ service: "ac-repair", step: 2, outcome: "closed", locale: "en" })]);
  });

  it("leaving the wizard (unmount) sends abandoned/left; a quick remount does not", async () => {
    const first = render(
      <>
        <WizardExitTracker />
        <StepViewed step={1} service="ac-repair" />
      </>,
    );
    // Unmount + immediate remount (e.g. React dev double effects): nothing.
    first.unmount();
    const second = render(<WizardExitTracker />);
    await act(() => new Promise((r) => setTimeout(r, 5)));
    expect(abandoned()).toEqual([]);
    second.unmount();
    await act(() => new Promise((r) => setTimeout(r, 5)));
    expect(abandoned()).toEqual([expect.objectContaining({ service: "ac-repair", step: 1, outcome: "left" })]);
  });
});
