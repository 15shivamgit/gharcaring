import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { RecordedRoute } from "@/lib/tracking/replay";
import { GpsSimulator, type SimJob } from "./gps-simulator";

// P5-T08 (07 §9): the dev GPS simulator replays a ride through the partner app's sender.
// fetch is faked; the replay and sender run on fake timers.

/** North ~300 m in 30 s, then 30 s standing. */
const ROUTE: RecordedRoute = {
  name: "Test ride",
  points: [
    { lat: 25.4, lng: 86.1, t: 0 },
    { lat: 25.4027, lng: 86.1, t: 30 },
    { lat: 25.4027, lng: 86.1, t: 60 },
  ],
};
const JOBS: SimJob[] = [
  { id: "b1", label: "GC-1 · AC Repair · on the way", status: "on_the_way" },
  { id: "b2", label: "GC-2 · RO Repair · arrived", status: "arrived" },
];

let answer: () => Promise<Response>;
const fetchMock = vi.fn((..._args: unknown[]) => answer());
const json = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });
const sentBodies = () => fetchMock.mock.calls.map((c) => JSON.parse((c[1] as RequestInit).body as string) as { lat: number; lng: number });
const progress = () => screen.getByTestId("sim-progress");
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  vi.useFakeTimers();
  answer = json({ saved: true, status: "on_the_way" });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function renderSim(jobs = JOBS) {
  return render(<GpsSimulator jobs={jobs} route={ROUTE} jobsHref="/en/partner/jobs" />);
}

describe("GpsSimulator", () => {
  it("no job on the way: says how to get one", () => {
    renderSim([]);
    expect(screen.getByTestId("sim-no-jobs")).toHaveTextContent("Start the journey on a job first");
    expect(screen.getByRole("link", { name: "My jobs" })).toHaveAttribute("href", "/en/partner/jobs");
  });

  it("plays the ride at 5× into the chosen job's live location", async () => {
    renderSim();
    expect(progress()).toHaveTextContent("0:00 / 1:00");
    expect(screen.getByText("Route: Test ride · 1:00 at 1×")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Job" }), { target: { value: "b2" } });
    fireEvent.click(button("Start"));
    expect(screen.getByRole("combobox", { name: "Job" })).toBeDisabled();
    expect(screen.getByTestId("sim-position")).toHaveTextContent("25.40000, 86.10000 · 0° · 36.0 km/h");

    await tick(1000); // the sender's first check: the first fix goes at once
    expect(fetchMock).toHaveBeenCalledWith("/api/bookings/b2/location", expect.objectContaining({ method: "POST" }));
    expect(sentBodies()[0]).toMatchObject({ lat: 25.4, lng: 86.1 });
    expect(screen.getByTestId("sim-sent")).toHaveTextContent("1 · last answer: answered (on_the_way)");
    expect(progress()).toHaveTextContent("0:05 / 1:00");

    await tick(10_000); // moved more than 10 m, 10 s later: the next point goes
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sentBodies()[1]!.lat).toBeGreaterThan(25.402);
  });

  it("pause stops sending; resume goes on from there; 1× is real time; reset starts over", async () => {
    renderSim();
    fireEvent.click(screen.getByRole("radio", { name: "1×" }));
    fireEvent.click(button("Start"));
    await tick(3000);
    expect(progress()).toHaveTextContent("0:03 / 1:00");
    fireEvent.click(button("Pause"));
    await tick(30_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(button("Resume"));
    expect(progress()).toHaveTextContent("0:03 / 1:00");
    fireEvent.click(screen.getByRole("radio", { name: "5×" })); // while it runs
    await tick(2000);
    expect(progress()).toHaveTextContent("0:13 / 1:00");
    fireEvent.click(button("Pause"));
    fireEvent.click(button("Reset"));
    expect(progress()).toHaveTextContent("0:00 / 1:00");
    expect(screen.getByTestId("sim-position")).toHaveTextContent("—");
    expect(screen.getByTestId("sim-sent")).toHaveTextContent(/^0$/);
    expect(button("Start")).toBeInTheDocument();
  });

  it("at the end it stands still and keeps reporting", async () => {
    renderSim();
    fireEvent.click(button("Start"));
    await tick(14_000);
    expect(progress()).toHaveTextContent("1:00 / 1:00 · at the end, still reporting");
    expect(screen.getByTestId("sim-position")).toHaveTextContent("25.40270, 86.10000 · standing · 0.0 km/h");
  });

  it("the booking moved on: stops and says so", async () => {
    answer = json({ saved: false, status: "inspecting" });
    renderSim();
    fireEvent.click(button("Start"));
    await tick(1000);
    expect(screen.getByTestId("sim-stopped")).toHaveTextContent("Stopped: the booking is now inspecting.");
    expect(button("Resume")).toBeInTheDocument();
    await tick(30_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(button("Resume")); // starting again clears the message
    expect(screen.queryByTestId("sim-stopped")).toBeNull();
  });

  it("the server refuses or fails: says which", async () => {
    answer = json({ error: "NOT_FOUND" }, 404);
    renderSim();
    fireEvent.click(button("Start"));
    await tick(1000);
    expect(screen.getByTestId("sim-stopped")).toHaveTextContent("the server refused (signed out, or not your job)");
    expect(screen.getByTestId("sim-sent")).toHaveTextContent("1 · last answer: refused");

    answer = json({ error: "RATE_LIMITED" }, 429);
    fireEvent.click(button("Resume"));
    await tick(1000);
    expect(screen.getByTestId("sim-sent")).toHaveTextContent("2 · last answer: failed");
  });
});
