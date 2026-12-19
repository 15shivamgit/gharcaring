import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import type { LiveMapData } from "@/lib/admin/live-map";
import type { MapViewProps } from "@/components/map/map-view";

// P5-T07 (07 §8): the admin live map board — markers and lists, the 30 s poll and filters, the
// selected booking with its live bike. The poll's server action, fetch, timers and MapView are faked.

const h = vi.hoisted(() => ({ props: null as MapViewProps | null, mode: "light" as "light" | "dark" | null, refresh: vi.fn(), routerRefresh: vi.fn(), router: { refresh: () => {} } }));
h.router.refresh = h.routerRefresh;
vi.mock("@/lib/actions/admin-live-map", () => ({ refreshLiveMapAction: h.refresh }));
vi.mock("next/navigation", () => ({ useRouter: () => h.router }));

vi.mock("next/dynamic", () => ({
  default: (loader: () => Promise<unknown>) => {
    void loader();
    return function FakeMap(props: MapViewProps) {
      h.props = props;
      return <div data-testid="fake-map" />;
    };
  },
}));
vi.mock("@/components/map/map-view", () => ({ default: () => null }));
vi.mock("@/lib/hooks/use-color-mode", () => ({ useColorMode: () => h.mode }));

const T = Date.parse("2026-12-19T10:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const t = en.admin.lm;

const booking = (code: string, status: LiveMapData["bookings"][number]["status"], lat: number, extra: Partial<LiveMapData["bookings"][number]> = {}) => ({
  id: `id-${code}`,
  code,
  status,
  lat,
  lng: 86.12,
  city: "Begusarai",
  serviceEn: "AC Repair",
  serviceHi: "AC रिपेयर",
  scheduledDate: "2026-12-19",
  timeSlot: "09_12" as const,
  technician: null,
  ...extra,
});

const DATA: LiveMapData = {
  bookings: [
    booking("GC1", "pending", 25.4),
    booking("GC2", "on_the_way", 25.41, { technician: "Raju Sharma" }),
    booking("GC3", "in_repair", 25.42, { technician: "Amit Kumar" }),
    booking("GC4", "assigned", 25.43),
  ],
  technicians: [
    { id: "m1", name: "Raju Sharma", kind: "job", lat: 25.39, lng: 86.1, locatedAt: iso(T - 30_000) },
    { id: "m2", name: "Sohan Lal", kind: "online", lat: 25.44, lng: 86.14, locatedAt: iso(T - 180_000) },
  ],
  unpinned: 2,
  serverTime: iso(T),
};
const EMPTY: LiveMapData = { bookings: [], technicians: [], unpinned: 0, serverTime: iso(T) };

/** What the poll's server action answers (a rejection = the request failed). */
let mapAnswer: () => Promise<unknown>;
let locationAnswer: () => Response;
const fetchMock = vi.fn(async (_url: string, ..._rest: unknown[]) => locationAnswer());
const mapCalls = () => h.refresh.mock.calls.map(([filters]) => filters);
const locationCalls = () => fetchMock.mock.calls.length;

async function load(key: string | null = "pubkey") {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_OLA_MAPS_API_KEY", key ?? "");
  if (key === null) delete process.env.NEXT_PUBLIC_OLA_MAPS_API_KEY;
  return (await import("./live-map-board")).LiveMapBoard;
}

async function show(initial: LiveMapData = DATA, key: string | null = "pubkey") {
  const LiveMapBoard = await load(key);
  const view = render(
    <LiveMapBoard
      initial={initial}
      cities={[
        { value: "Begusarai", label: "Begusarai" },
        { value: "Patna", label: "Patna" },
      ]}
      centre={{ lat: 25.4182, lng: 86.1272 }}
      locale="en"
      t={t}
      status={en.status}
      slots={en.slots}
    />,
  );
  await act(() => vi.advanceTimersByTimeAsync(0));
  return view;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T);
  vi.stubGlobal("fetch", fetchMock);
  h.refresh.mockImplementation(() => mapAnswer());
  mapAnswer = async () => DATA;
  locationAnswer = () => Response.json({ status: "on_the_way", position: { lat: 25.405, lng: 86.12, heading: 30, speedKmh: 18, accuracyM: 10 }, updatedAt: iso(Date.now()), serverTime: iso(Date.now()) });
});

afterEach(() => {
  h.props = null;
  h.mode = "light";
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

const row = (code: string) => screen.getByTestId("lm-bookings").querySelector<HTMLButtonElement>(`[data-booking="${code}"]`)!;

describe("LiveMapBoard", () => {
  it("bookings as dots by group and technicians as rings; the lists say the same; fits all markers once", async () => {
    await show();
    expect(h.props!.marks).toEqual([
      { id: "id-GC1", at: { lat: 25.4, lng: 86.12 }, colour: "orange" },
      { id: "id-GC2", at: { lat: 25.41, lng: 86.12 }, colour: "blue" },
      { id: "id-GC3", at: { lat: 25.42, lng: 86.12 }, colour: "green" },
      { id: "id-GC4", at: { lat: 25.43, lng: 86.12 }, colour: "navy" },
      { id: "tech:m1", at: { lat: 25.39, lng: 86.1 }, colour: "blue", ring: true },
      { id: "tech:m2", at: { lat: 25.44, lng: 86.14 }, colour: "green", ring: true },
    ]);
    expect(h.props!.fit).toEqual({ corners: [{ lat: 25.39, lng: 86.1 }, { lat: 25.44, lng: 86.14 }] });
    expect(h.props).toMatchObject({ apiKey: "pubkey", mode: "light", start: { centre: { lat: 25.4182, lng: 86.1272 }, zoom: 12 }, label: t.mapLabel, vehicle: null, vehicleLabel: t.bike });
    expect(screen.getByTestId("lm-map")).toHaveTextContent("Loading map…");

    expect(screen.getByRole("heading", { name: "Bookings (4)" })).toBeInTheDocument();
    expect(screen.getByText("2 more have no map pin.")).toBeInTheDocument();
    expect(row("GC1")).toHaveTextContent("GC1AC Repair · Sat, 19 Dec · 9 AM – 12 PMPending");
    const techs = screen.getByTestId("lm-technicians");
    expect(within(techs).getByText("Raju Sharma").closest("li")).toHaveTextContent("On a job · location just now");
    expect(within(techs).getByText("Sohan Lal").closest("li")).toHaveTextContent("Online · location 3 min ago");

    // A later poll doesn't move the map again.
    const fit = h.props!.fit;
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(h.props!.fit).toBe(fit);
  });

  it("polls at once and every 30 s; a failure says so and keeps the last data; a new filter asks at once", async () => {
    await show();
    expect(mapCalls()).toEqual([{ city: "", status: "all" }]);
    mapAnswer = () => Promise.reject(new Error("offline"));
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(screen.getByTestId("lm-failed")).toHaveTextContent("Couldn't refresh — showing the last update.");
    expect(screen.getByRole("heading", { name: "Bookings (4)" })).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(29_999));
    expect(mapCalls()).toHaveLength(2);

    mapAnswer = async () => ({ ...DATA, bookings: [DATA.bookings[1]!], unpinned: 0 });
    fireEvent.change(screen.getByTestId("lm-city"), { target: { value: "Patna" } });
    fireEvent.change(screen.getByTestId("lm-status"), { target: { value: "travelling" } });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(mapCalls().at(-1)).toEqual({ city: "Patna", status: "travelling" });
    expect(screen.queryByTestId("lm-failed")).toBeNull();
    expect(screen.getByRole("heading", { name: "Bookings (1)" })).toBeInTheDocument();
    expect(screen.queryByText(/no map pin/)).toBeNull();
  });

  it("an answer for an old filter is dropped", async () => {
    let release = (_: LiveMapData) => undefined as void;
    mapAnswer = () => new Promise<LiveMapData>((r) => (release = r));
    await show();
    const first = release;
    mapAnswer = async () => EMPTY;
    fireEvent.change(screen.getByTestId("lm-status"), { target: { value: "waiting" } });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText("No unfinished bookings here.")).toBeInTheDocument();
    await act(async () => first(DATA));
    expect(screen.getByText("No unfinished bookings here.")).toBeInTheDocument();
  });

  it("signed out or no longer allowed: the page refreshes (to login or 'no access')", async () => {
    mapAnswer = async () => ({ ok: false, code: "UNAUTHENTICATED" });
    await show();
    expect(h.routerRefresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("lm-failed")).toBeNull();
  });

  it("selecting a travelling booking: the panel, the camera moves, its live bike every ~10 s; closing stops it", async () => {
    await show();
    fireEvent.click(row("GC2"));
    const panel = screen.getByTestId("lm-selected");
    expect(within(panel).getByRole("link", { name: "GC2" })).toHaveAttribute("href", "/en/admin/bookings/id-GC2");
    expect(panel).toHaveTextContent("On the way");
    expect(panel).toHaveTextContent("AC Repair · Begusarai");
    expect(panel).toHaveTextContent("Raju Sharma");
    expect(row("GC2")).toHaveAttribute("aria-pressed", "true");
    expect(h.props!.goTo).toEqual({ centre: { lat: 25.41, lng: 86.12 }, zoom: 15 });

    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(fetchMock).toHaveBeenCalledWith("/api/bookings/id-GC2/location", expect.anything());
    expect(screen.getByTestId("lm-live")).toHaveTextContent("Live · updated just now");
    expect(h.props!.vehicle).toEqual({ at: { lat: 25.405, lng: 86.12 }, heading: 30 });
    const vehicle = h.props!.vehicle;

    // No new point for 2 minutes.
    const stuck = iso(Date.now());
    locationAnswer = () => Response.json({ status: "on_the_way", position: { lat: 25.405, lng: 86.12, heading: 30, speedKmh: 18, accuracyM: 10 }, updatedAt: stuck, serverTime: iso(Date.now()) });
    await act(() => vi.advanceTimersByTimeAsync(130_000));
    expect(screen.getByTestId("lm-live")).toHaveTextContent("Live · updated 2 min ago");
    expect(h.props!.vehicle).toBe(vehicle); // the same point: no new glide

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByTestId("lm-selected")).toBeNull();
    expect(h.props!.vehicle).toBeNull();
    const calls = locationCalls();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(locationCalls()).toBe(calls);
  });

  it("a travelling booking with no point yet waits; one gone (404) shows no live line", async () => {
    locationAnswer = () => Response.json({ status: "on_the_way", position: null, updatedAt: null, serverTime: iso(Date.now()) });
    await show();
    fireEvent.click(row("GC2"));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByTestId("lm-live")).toHaveTextContent("Waiting for the technician's location…");

    locationAnswer = () => new Response(null, { status: 404 });
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(screen.queryByTestId("lm-live")).toBeNull();
  });

  it("selecting from the map; a technician's ring opens nothing; a booking not travelling has no live point", async () => {
    await show();
    act(() => h.props!.onMarkClick!("tech:m1"));
    expect(screen.queryByTestId("lm-selected")).toBeNull();
    act(() => h.props!.onMarkClick!("id-GC3"));
    expect(screen.getByTestId("lm-selected")).toHaveTextContent("In repair");
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(locationCalls()).toBe(0);
    expect(screen.queryByTestId("lm-live")).toBeNull();
    act(() => h.props!.onMarkClick!("id-GC4"));
    expect(screen.getByTestId("lm-selected")).toHaveTextContent("No technician yet");
    h.props!.onMoveEnd({ lat: 0, lng: 0 }, true);
  });

  it("nothing yet: the empty lines, no fit until the first poll brings markers", async () => {
    mapAnswer = async () => EMPTY;
    await show(EMPTY);
    expect(screen.getByText("No unfinished bookings here.")).toBeInTheDocument();
    expect(screen.getByText("No technician is online here right now.")).toBeInTheDocument();
    expect(h.props!.fit).toBeNull();
    mapAnswer = async () => DATA;
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(h.props!.fit).toEqual({ corners: [{ lat: 25.39, lng: 86.1 }, { lat: 25.44, lng: 86.14 }] });
  });

  it("Hindi service names", async () => {
    const LiveMapBoard = await load();
    render(<LiveMapBoard initial={DATA} cities={[]} centre={{ lat: 25.4, lng: 86.1 }} locale="hi" t={t} status={en.status} slots={en.slots} />);
    expect(screen.getByTestId("lm-bookings")).toHaveTextContent("AC रिपेयर");
  });

  it("the map: ready hides Loading; a failure (or no key) leaves the lists; no colour mode yet, no map", async () => {
    const first = await show();
    act(() => h.props!.onReady());
    expect(screen.getByTestId("lm-map")).not.toHaveTextContent("Loading map…");
    act(() => h.props!.onFail());
    expect(screen.getByTestId("lm-map-unavailable")).toHaveTextContent("The map isn't available right now");
    expect(screen.getByTestId("lm-bookings")).toBeInTheDocument();
    first.unmount();

    for (const key of ["", null]) {
      const view = await show(DATA, key);
      expect(view.getByTestId("lm-map-unavailable")).toBeInTheDocument();
      view.unmount();
    }

    h.mode = null;
    h.props = null;
    const view = await show();
    expect(view.getByTestId("lm-map")).toBeInTheDocument();
    expect(h.props).toBeNull();
  });
});
