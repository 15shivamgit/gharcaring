import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import en from "@/messages/en.json";
import type { MapViewProps } from "./map-view";

// P4-T03 (05 §4 "Location picker"): GPS, search, the map under a fixed pin, what's at the pin.

const h = vi.hoisted(() => ({ mapProps: null as MapViewProps | null, searchPlaces: vi.fn(), placeAt: vi.fn(), track: vi.fn() }));

vi.mock("next/dynamic", () => ({
  default: (loader: () => Promise<unknown>) => {
    void loader(); // the real map module, mocked below: only this screen asks for it
    return function FakeMap(props: MapViewProps) {
      h.mapProps = props;
      return <div data-testid="fake-map" />;
    };
  },
}));
vi.mock("./map-view", () => ({ default: () => null }));
vi.mock("@/lib/maps/client", () => ({ searchPlaces: h.searchPlaces, placeAt: h.placeAt }));
vi.mock("@/lib/analytics/track", () => ({ track: h.track }));

const t = en.map;
const PLACE = { area: "Vishnupur", locality: "Begusarai", district: "Begusarai", pincode: "851101" };
const KALI = { id: "k", title: "Kali Asthan", subtitle: "Begusarai, Bihar", lat: 25.41, lng: 86.13, distanceM: 500 };
const SADAR = { id: "s", title: "Sadar Hospital", subtitle: "", lat: 25.42, lng: 86.12, distanceM: 900 };

/** `null` = the key isn't set at all. */
async function load(key: string | null = "pubkey") {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_OLA_MAPS_API_KEY", key ?? "");
  if (key === null) delete process.env.NEXT_PUBLIC_OLA_MAPS_API_KEY;
  return (await import("./location-picker")).LocationPicker;
}

async function setup(props: { cityKey?: string; initial?: { lat: number; lng: number } | null; key?: string | null; invalid?: boolean } = {}) {
  const LocationPicker = await load(props.key === undefined ? "pubkey" : props.key);
  const onChange = vi.fn();
  const onPlace = vi.fn();
  const view = render(
    <LocationPicker cityKey={props.cityKey ?? "begusarai"} initial={props.initial ?? null} t={t} onChange={onChange} onPlace={onPlace} invalid={props.invalid} />,
  );
  const rerender = (cityKey: string) => view.rerender(<LocationPicker cityKey={cityKey} initial={props.initial ?? null} t={t} onChange={onChange} onPlace={onPlace} />);
  return { onChange, onPlace, rerender, view };
}

const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const status = () => screen.getByTestId("pin-status");
const hidden = (name: string) => document.querySelector<HTMLInputElement>(`input[name="${name}"]`);
const search = () => screen.getByTestId("place-search");
const type = async (value: string) => {
  fireEvent.change(search(), { target: { value } });
  await advance(300);
};

function geolocation(impl: ((ok: PositionCallback, fail: PositionErrorCallback) => void) | null) {
  const geo = impl ? { getCurrentPosition: vi.fn(impl) } : undefined;
  if (geo) Object.defineProperty(navigator, "geolocation", { value: geo, configurable: true });
  else Reflect.deleteProperty(navigator, "geolocation");
  return geo;
}

beforeEach(() => {
  vi.useFakeTimers();
  h.mapProps = null;
  h.searchPlaces.mockReset();
  h.placeAt.mockReset().mockResolvedValue(PLACE);
  h.track.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  Reflect.deleteProperty(navigator, "geolocation");
});

describe("LocationPicker", () => {
  it("opens on the city with no pin; the pin shows once the map is ready", async () => {
    await setup();
    expect(status()).toHaveTextContent(t.pinNone);
    expect(hidden("lat")).toBeNull();
    expect(h.mapProps).toMatchObject({ apiKey: "pubkey", mode: "light", start: { centre: { lat: 25.4182, lng: 86.1272 }, zoom: 13 }, goTo: null, label: t.mapLabel });
    expect(screen.getByText(t.mapLoading)).toBeInTheDocument();
    expect(screen.queryByTestId("centre-pin")).toBeNull();
    act(() => h.mapProps!.onReady());
    expect(screen.queryByText(t.mapLoading)).toBeNull();
    expect(screen.getByTestId("centre-pin")).toBeInTheDocument();
  });

  it("moving the map sets the pin; what's there is suggested 700 ms later", async () => {
    const { onChange, onPlace } = await setup();
    act(() => h.mapProps!.onMoveEnd({ lat: 25.4, lng: 86.1 }, false)); // our own camera move
    expect(status()).toHaveTextContent(t.pinNone);
    act(() => h.mapProps!.onMoveEnd({ lat: 25.4191234567, lng: 86.1281 }, true));
    expect(status()).toHaveTextContent(t.pinSet);
    expect(hidden("lat")).toHaveValue("25.419123");
    expect(hidden("lng")).toHaveValue("86.1281");
    expect(onChange).toHaveBeenLastCalledWith({ pin: { lat: 25.4191234567, lng: 86.1281 }, method: "drag", outcome: "no_search" });
    await advance(700);
    expect(h.placeAt).toHaveBeenCalledWith({ lat: 25.4191234567, lng: 86.1281 }, expect.anything());
    expect(status()).toHaveTextContent("Pin set near Vishnupur, Begusarai, 851101.");
    expect(onPlace).toHaveBeenCalledWith(PLACE);
  });

  it("nothing at the pin: just 'Pin set'; a move while asking drops the old answer", async () => {
    const { onPlace } = await setup();
    let answer: (p: unknown) => void = () => {};
    h.placeAt.mockImplementationOnce(() => new Promise((r) => (answer = r))).mockResolvedValueOnce(null);
    act(() => h.mapProps!.onMoveEnd({ lat: 25.4, lng: 86.1 }, true));
    await advance(700);
    act(() => h.mapProps!.onMoveEnd({ lat: 25.41, lng: 86.11 }, true));
    await act(async () => answer(PLACE));
    await advance(700);
    expect(onPlace).not.toHaveBeenCalled();
    expect(status()).toHaveTextContent(t.pinSet);
    // A place with no area names the locality; empty parts are left out.
    h.placeAt.mockResolvedValueOnce({ area: "", locality: "Ulao", district: "", pincode: "" });
    act(() => h.mapProps!.onMoveEnd({ lat: 25.42, lng: 86.12 }, true));
    await advance(700);
    expect(status()).toHaveTextContent("Pin set near Ulao.");
  });

  it("search: 3+ characters after 300 ms, pick with the keyboard → the map goes there, outcome found", async () => {
    const { onChange } = await setup();
    h.searchPlaces.mockResolvedValue({ ok: true, suggestions: [KALI, SADAR] });
    await type("ka");
    expect(h.searchPlaces).not.toHaveBeenCalled();
    await type("kali");
    expect(h.searchPlaces).toHaveBeenCalledTimes(1);
    expect(h.searchPlaces).toHaveBeenCalledWith("begusarai", "kali", expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(screen.getByTestId("search-note")).toHaveTextContent("2 places found");
    expect(search()).toHaveAttribute("aria-expanded", "true");
    const options = screen.getAllByTestId("place-option");
    expect(options[0]).toHaveTextContent("Kali AsthanBegusarai, Bihar");
    fireEvent.keyDown(search(), { key: "Enter" }); // nothing highlighted yet
    fireEvent.keyDown(search(), { key: "a" });
    fireEvent.keyDown(search(), { key: "ArrowUp" }); // wraps to the last
    expect(options[1]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(search(), { key: "ArrowDown" });
    expect(search()).toHaveAttribute("aria-activedescendant", options[0]!.id);
    fireEvent.keyDown(search(), { key: "Enter" });
    expect(search()).toHaveValue("Kali Asthan");
    expect(search()).toHaveAttribute("aria-expanded", "false");
    expect(h.mapProps!.goTo).toEqual({ centre: { lat: 25.41, lng: 86.13 }, zoom: 17 });
    expect(onChange).toHaveBeenLastCalledWith({ pin: { lat: 25.41, lng: 86.13 }, method: "search", outcome: "found" });
    // Picked: no new search for the filled-in title.
    await advance(1000);
    expect(h.searchPlaces).toHaveBeenCalledTimes(1);
    // Fine-tuning by dragging keeps "found".
    act(() => h.mapProps!.onMoveEnd({ lat: 25.4101, lng: 86.1301 }, true));
    expect(onChange).toHaveBeenLastCalledWith({ pin: { lat: 25.4101, lng: 86.1301 }, method: "drag", outcome: "found" });
  });

  it("search: tap an option, Escape closes the list, typing again searches again", async () => {
    await setup();
    h.searchPlaces.mockResolvedValue({ ok: true, suggestions: [KALI, SADAR] });
    await type("sadar");
    fireEvent.keyDown(search(), { key: "Escape" });
    expect(search()).toHaveAttribute("aria-expanded", "false");
    fireEvent.keyDown(search(), { key: "ArrowDown" }); // closed: ignored
    await type("sadar h");
    fireEvent.keyDown(search(), { key: "ArrowDown" }); // from nothing: the first
    expect(screen.getAllByTestId("place-option")[0]).toHaveAttribute("aria-selected", "true");
    fireEvent.mouseEnter(screen.getAllByTestId("place-option")[1]!);
    expect(screen.getAllByTestId("place-option")[1]).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getAllByTestId("place-option")[1]!);
    expect(hidden("lat")).toHaveValue("25.42");
    await type("kal");
    expect(h.searchPlaces).toHaveBeenCalledTimes(3);
    await type("k"); // too short: list and note cleared
    expect(screen.getByTestId("search-note")).toBeEmptyDOMElement();
  });

  it("no results: the hint (+ English letters for Hindi), counted once per search string, outcome not_found", async () => {
    const { onChange } = await setup();
    h.searchPlaces.mockResolvedValue({ ok: true, suggestions: [] });
    await type("ward 12 vishnupur");
    expect(screen.getByTestId("search-note")).toHaveTextContent(t.noResults);
    expect(screen.getByTestId("search-note")).not.toHaveTextContent(t.tryEnglish);
    expect(h.track).toHaveBeenCalledWith("maps_lookup_failed", { surface: "address_picker", outcome: "no_results", city: "begusarai", query_length: 17 });
    await type("ward 12 vishnupu");
    await type("ward 12 vishnupur");
    expect(h.track).toHaveBeenCalledTimes(2);
    await type("काली स्थान");
    expect(screen.getByTestId("search-note")).toHaveTextContent(`${t.noResults} ${t.tryEnglish}`);
    act(() => h.mapProps!.onMoveEnd({ lat: 25.4, lng: 86.1 }, true));
    expect(onChange).toHaveBeenLastCalledWith({ pin: { lat: 25.4, lng: 86.1 }, method: "drag", outcome: "not_found" });
  });

  it("search down: says so and counts an error; a superseded answer is ignored", async () => {
    await setup();
    h.searchPlaces.mockResolvedValueOnce({ ok: false, error: "unavailable" });
    await type("pmch");
    expect(screen.getByTestId("search-note")).toHaveTextContent(t.searchDown);
    expect(h.track).toHaveBeenCalledWith("maps_lookup_failed", { surface: "address_picker", outcome: "error", city: "begusarai", query_length: 4 });
    h.searchPlaces.mockResolvedValueOnce({ ok: false, error: "aborted" });
    await type("pmch 2");
    expect(screen.getByTestId("search-note")).toHaveTextContent(t.searching);
    expect(h.track).toHaveBeenCalledTimes(1);
  });

  it("GPS: a good fix sets the pin there; a rough one asks to check; blocked / failed / missing say so", async () => {
    const { onChange } = await setup();
    let ok: PositionCallback = () => {};
    let fail: PositionErrorCallback = () => {};
    const geo = geolocation((s, e) => ((ok = s), (fail = e)));
    fireEvent.click(screen.getByTestId("use-location"));
    expect(screen.getByTestId("use-location")).toBeDisabled();
    expect(screen.getByTestId("use-location")).toHaveTextContent(t.locating);
    expect(geo!.getCurrentPosition).toHaveBeenCalledWith(expect.any(Function), expect.any(Function), { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 });
    act(() => ok({ coords: { latitude: 25.43, longitude: 86.14, accuracy: 18.4 } } as GeolocationPosition));
    expect(status()).toHaveTextContent(t.pinFromGps);
    expect(screen.queryByTestId("gps-note")).toBeNull();
    expect(h.mapProps!.goTo).toEqual({ centre: { lat: 25.43, lng: 86.14 }, zoom: 17 });
    expect(onChange).toHaveBeenLastCalledWith({ pin: { lat: 25.43, lng: 86.14 }, method: "gps", outcome: "no_search" });

    fireEvent.click(screen.getByTestId("use-location"));
    act(() => ok({ coords: { latitude: 25.43, longitude: 86.14, accuracy: 250.2 } } as GeolocationPosition));
    expect(screen.getByTestId("gps-note")).toHaveTextContent("Your location is approximate (about 250 m).");

    fireEvent.click(screen.getByTestId("use-location"));
    act(() => fail({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError));
    expect(screen.getByTestId("gps-note")).toHaveTextContent(t.locationDenied);
    fireEvent.click(screen.getByTestId("use-location"));
    act(() => fail({ code: 3, PERMISSION_DENIED: 1 } as GeolocationPositionError));
    expect(screen.getByTestId("gps-note")).toHaveTextContent(t.locationUnavailable);

    geolocation(null);
    fireEvent.click(screen.getByTestId("use-location"));
    expect(screen.getByTestId("gps-note")).toHaveTextContent(t.locationUnavailable);
  });

  it("a new city before a pin moves the map there; after a pin it stays; 'Other' has no search", async () => {
    const { rerender } = await setup();
    rerender("begusarai");
    expect(h.mapProps!.goTo).toBeNull();
    rerender("patna");
    expect(h.mapProps!.goTo).toEqual({ centre: { lat: 25.5941, lng: 85.1376 }, zoom: 13 });
    act(() => h.mapProps!.onMoveEnd({ lat: 25.6, lng: 85.14 }, true));
    rerender("khagaria");
    expect(h.mapProps!.goTo).toEqual({ centre: { lat: 25.5941, lng: 85.1376 }, zoom: 13 });
    rerender("other");
    expect(screen.queryByTestId("place-search")).toBeNull();
    expect(screen.getByText(t.searchOtherCity)).toBeInTheDocument();
  });

  it("a saved pin: the map opens on it and it is sent again unchanged (no new pin event)", async () => {
    const { onChange } = await setup({ initial: { lat: 25.4182, lng: 86.1272 } });
    expect(h.mapProps!.start).toEqual({ centre: { lat: 25.4182, lng: 86.1272 }, zoom: 17 });
    expect(hidden("lat")).toHaveValue("25.4182");
    expect(status()).toHaveTextContent(t.pinSet);
    expect(onChange).toHaveBeenLastCalledWith(null);
    await advance(1000);
    expect(h.placeAt).not.toHaveBeenCalled();
  });

  it("no map (WebGL / Ola failed, or no key): a note in the box, GPS still works, no search", async () => {
    await setup();
    act(() => h.mapProps!.onFail());
    expect(screen.getByTestId("map-unavailable")).toHaveTextContent(t.mapUnavailable);
    expect(screen.queryByTestId("place-search")).toBeNull();
    expect(screen.queryByText(t.searchOtherCity)).toBeNull();
    h.mapProps = null;
    await setup({ key: "" });
    await setup({ key: null }); // not set at all
    expect(h.mapProps).toBeNull();
    expect(screen.getAllByTestId("map-unavailable")).toHaveLength(3);
    expect(screen.getAllByTestId("use-location")).toHaveLength(3);
  });

  it("P4-T04: no map and no pin → the form may save without one; a pin always goes instead", async () => {
    await setup();
    expect(hidden("pinUnavailable")).toBeNull(); // the map is still loading
    act(() => h.mapProps!.onFail());
    expect(hidden("pinUnavailable")).toHaveValue("1");
    const geo = geolocation((ok) => ok({ coords: { latitude: 25.42, longitude: 86.13, accuracy: 20 } } as GeolocationPosition));
    fireEvent.click(screen.getByTestId("use-location"));
    expect(geo!.getCurrentPosition).toHaveBeenCalled();
    expect(hidden("lat")).toHaveValue("25.42");
    expect(hidden("pinUnavailable")).toBeNull();
  });

  it("P4-T04: refused for a missing pin → marked until a pin is set", async () => {
    await setup({ invalid: true });
    const box = screen.getByTestId("location-picker");
    expect(box).toHaveAttribute("data-invalid");
    act(() => h.mapProps!.onReady());
    act(() => h.mapProps!.onMoveEnd({ lat: 25.43, lng: 86.14 }, true));
    expect(box).not.toHaveAttribute("data-invalid");
  });

  it("server HTML: the fixed box, no map yet (the colour mode is known only in the browser)", async () => {
    const LocationPicker = await load();
    const html = renderToString(<LocationPicker cityKey="begusarai" initial={null} t={t} />);
    expect(html).toContain('data-testid="map-box"');
    expect(html).not.toContain("fake-map");
    expect(html).toContain(t.useLocation);
  });
});
