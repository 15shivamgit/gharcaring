import { describe, expect, it, vi } from "vitest";
import { createOlaProvider, OLA_TIMEOUT_MS, STATIC_MAX_BYTES } from "./ola";

// P4-T02 (05 §4): the Ola implementation against a mocked fetch. Answer shapes are the ones the
// P4-T01 baseline recorded.

const KEY = "k".repeat(40);
const HOME = { lat: 25.4182, lng: 86.1272 };

type Call = { url: URL; init: RequestInit };
function mock(...answers: (Response | Error)[]) {
  const calls: Call[] = [];
  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: new URL(String(input)), init: init ?? {} });
    const next = answers.shift()!;
    if (next instanceof Error) throw next;
    return next;
  });
  return { provider: createOlaProvider(KEY, { fetchImpl: fetchImpl as unknown as typeof fetch }), calls };
}
const json = (body: unknown, status = 200) => Response.json(body, { status });
const named = (name: string) => Object.assign(new Error(name), { name });

describe("requests", () => {
  it("sends the key, a request id, the timeout and no caching; never puts the key in an answer", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const { provider, calls } = mock(json({ predictions: [] }));
    expect(await provider.autocomplete("kali asthan", HOME)).toEqual({ ok: true, value: [] });
    const { url, init } = calls[0]!;
    expect(`${url.origin}${url.pathname}`).toBe("https://api.olamaps.io/places/v1/autocomplete");
    expect(Object.fromEntries(url.searchParams)).toEqual({ input: "kali asthan", location: "25.4182,86.1272", api_key: KEY });
    expect(init).toMatchObject({ method: "GET", cache: "no-store" });
    expect((init.headers as Record<string, string>)["X-Request-Id"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(timeout).toHaveBeenCalledWith(OLA_TIMEOUT_MS);
    timeout.mockRestore();
  });

  it("maps timeouts, network errors, HTTP errors and odd bodies to error codes", async () => {
    const forbidden = new Response("Domain is not allowed", { status: 403 });
    const { provider } = mock(named("TimeoutError"), new Error("ECONNRESET"), forbidden, new Response("not json"), json([1, 2]), new Response("null"));
    expect(await provider.autocomplete("x", HOME)).toEqual({ ok: false, error: "timeout" });
    expect(await provider.reverseGeocode(HOME)).toEqual({ ok: false, error: "network" });
    expect(await provider.autocomplete("x", HOME)).toEqual({ ok: false, error: "http_403" });
    expect(forbidden.bodyUsed || forbidden.body?.locked).toBeTruthy(); // the body is let go
    expect(await provider.autocomplete("x", HOME)).toEqual({ ok: false, error: "bad_answer" });
    expect(await provider.autocomplete("x", HOME)).toEqual({ ok: false, error: "bad_answer" });
    expect(await provider.directions(HOME, HOME)).toEqual({ ok: false, error: "bad_answer" });
  });

  it("something thrown that isn't an Error is a network error", async () => {
    const fetchImpl = vi.fn(async () => Promise.reject(null));
    const provider = createOlaProvider(KEY, { fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(await provider.reverseGeocode(HOME)).toEqual({ ok: false, error: "network" });
  });

  it("an HTTP error without a body, or whose body can't be let go, is still an error code", async () => {
    const stuck = new Response("x", { status: 502 });
    vi.spyOn(stuck.body!, "cancel").mockRejectedValue(new Error("locked"));
    const { provider } = mock(new Response(null, { status: 500 }), stuck, new Response(null, { status: 404 }));
    expect(await provider.reverseGeocode(HOME)).toEqual({ ok: false, error: "http_500" });
    expect(await provider.reverseGeocode(HOME)).toEqual({ ok: false, error: "http_502" });
    expect(await provider.staticMap({ center: HOME, zoom: 16, width: 400, height: 240, mode: "light" })).toEqual({ ok: false, error: "http_404" });
  });
});

describe("autocomplete", () => {
  it("keeps predictions with an id, a name and a point; falls back to the description", async () => {
    const { provider } = mock(
      json({
        predictions: [
          {
            place_id: "ola-1",
            description: "Begusarai Junction, Subhash Nagar, Begusarai",
            structured_formatting: { main_text: " Begusarai Junction ", secondary_text: "Subhash Nagar, Begusarai" },
            geometry: { location: { lat: 25.4249, lng: 86.1341 } },
          },
          { place_id: "ola-2", description: "Kali Asthan, Vasant Vihar", geometry: { location: { lat: 25.4165, lng: 86.1272 } } },
          { place_id: "ola-3", description: "No point" },
          { place_id: "ola-4", description: "Bad point", geometry: { location: { lat: "25", lng: 86 } } },
          { description: "No id", geometry: { location: { lat: 25, lng: 86 } } },
          { place_id: "ola-6", geometry: { location: { lat: 25, lng: 86 } } },
          null,
        ],
      }),
      json({ status: "ok" }),
    );
    expect(await provider.autocomplete("begusarai", HOME)).toEqual({
      ok: true,
      value: [
        { id: "ola-1", title: "Begusarai Junction", subtitle: "Subhash Nagar, Begusarai", lat: 25.4249, lng: 86.1341 },
        { id: "ola-2", title: "Kali Asthan, Vasant Vihar", subtitle: "", lat: 25.4165, lng: 86.1272 },
      ],
    });
    expect(await provider.autocomplete("nothing", HOME)).toEqual({ ok: true, value: [] });
  });
});

describe("reverseGeocode", () => {
  const component = (types: string[], long_name: unknown) => ({ types, long_name });

  it("takes the area from the components, not the shop's name", async () => {
    const { provider, calls } = mock(
      json({
        results: [
          {
            name: "Mega Shop",
            formatted_address: "Mega Shop, Vishnupur, Sarvodaya Nagar, Begusarai, Bihar, 851101, India",
            address_components: [
              component(["administrative_area_level_2"], "Begusarai"),
              component(["locality"], "Begusarai"),
              component(["sublocality"], "Tilak Nagar"),
              component(["neighborhood"], "Vishnupur"),
              component(["postal_code"], "851101"),
            ],
          },
        ],
      }),
    );
    expect(await provider.reverseGeocode(HOME)).toEqual({ ok: true, value: { area: "Vishnupur", locality: "Begusarai", district: "Begusarai", pincode: "851101" } });
    expect(calls[0]!.url.pathname).toBe("/places/v1/reverse-geocode");
    expect(calls[0]!.url.searchParams.get("latlng")).toBe("25.4182,86.1272");
  });

  it("falls back from neighbourhood to sublocality to locality; drops a bad PIN", async () => {
    const { provider } = mock(
      json({ results: [{ address_components: [component(["sublocality"], "Ulao"), component(["locality"], "Barauni"), component(["postal_code"], "8511")] }] }),
      json({ results: [{ address_components: [component(["locality"], "Patna"), component("x" as never, "odd"), null] }] }),
    );
    expect(await provider.reverseGeocode(HOME)).toEqual({ ok: true, value: { area: "Ulao", locality: "Barauni", district: "", pincode: "" } });
    expect(await provider.reverseGeocode(HOME)).toEqual({ ok: true, value: { area: "Patna", locality: "Patna", district: "", pincode: "" } });
  });

  it("nothing there → null", async () => {
    const { provider } = mock(
      json({ results: [] }),
      json({ status: "zero_results" }),
      json({ results: [{ formatted_address: "Somewhere" }] }),
      json({ results: [{ address_components: [component(["country"], "India")] }] }),
      json({ results: [{ address_components: [component(["postal_code"], "851101")] }] }),
      json({ results: [{ address_components: [component(["administrative_area_level_2"], "Begusarai")] }] }),
    );
    for (let i = 0; i < 4; i++) expect(await provider.reverseGeocode(HOME)).toEqual({ ok: true, value: null });
    expect(await provider.reverseGeocode(HOME)).toEqual({ ok: true, value: { area: "", locality: "", district: "", pincode: "851101" } });
    expect(await provider.reverseGeocode(HOME)).toEqual({ ok: true, value: { area: "", locality: "", district: "Begusarai", pincode: "" } });
  });
});

describe("directions", () => {
  it("POSTs origin and destination; sums the legs and decodes the path", async () => {
    const { provider, calls } = mock(
      json({
        routes: [
          {
            overview_polyline: "}wdzC}`vlOVcBzAX",
            legs: [
              {
                distance: 1000.4,
                duration: 120,
                steps: [
                  { maneuver: "depart", start_location: { lat: 25.4249, lng: 86.1341 } },
                  { maneuver: "turn-right", start_location: { lat: 25.4246, lng: 86.1346 } },
                  { maneuver: "", start_location: { lat: 25.4, lng: 86.1 } },
                  { maneuver: "turn-left", start_location: { lat: "x", lng: 86.1 } },
                  null,
                ],
              },
              { distance: 401, duration: 75.6, steps: "none" },
            ],
          },
        ],
      }),
    );
    const to = { lat: 25.4189, lng: 86.1352 };
    const result = await provider.directions({ lat: 25.4249, lng: 86.1341 }, to);
    expect(result).toEqual({
      ok: true,
      value: {
        distanceM: 1401,
        durationS: 196,
        path: [expect.objectContaining({ lat: 25.42479 }), expect.anything(), expect.anything()],
        steps: [
          { maneuver: "depart", at: { lat: 25.4249, lng: 86.1341 } },
          { maneuver: "turn-right", at: { lat: 25.4246, lng: 86.1346 } },
        ],
      },
    });
    expect(calls[0]!.init.method).toBe("POST");
    expect(calls[0]!.url.pathname).toBe("/routing/v1/directions");
    expect(calls[0]!.url.searchParams.get("origin")).toBe("25.4249,86.1341");
    expect(calls[0]!.url.searchParams.get("destination")).toBe("25.4189,86.1352");
    expect(calls[0]!.url.searchParams.get("mode")).toBe("bike");
  });

  it("no route → null; incomplete routes are bad answers", async () => {
    const { provider } = mock(
      json({ routes: [] }),
      json({ status: "ok" }),
      json({ routes: [{ overview_polyline: "}wdzC}`vlOVcBzAX", legs: [] }] }),
      json({ routes: [{ overview_polyline: "}wdzC}`vlOVcBzAX", legs: [{ distance: 1, duration: "2" }] }] }),
      json({ routes: [{ overview_polyline: "}wdzC}`vlOVcBzAX", legs: [{ distance: null, duration: 2 }] }] }),
      json({ routes: [{ overview_polyline: "}wdzC}`vlO", legs: [{ distance: 1, duration: 2 }] }] }),
      json({ routes: [{ legs: "x" }] }),
    );
    expect(await provider.directions(HOME, HOME)).toEqual({ ok: true, value: null });
    expect(await provider.directions(HOME, HOME)).toEqual({ ok: true, value: null });
    for (let i = 0; i < 5; i++) expect(await provider.directions(HOME, HOME)).toEqual({ ok: false, error: "bad_answer" });
  });
});

describe("staticMap and styleUrl", () => {
  const png = (bytes: number, type = "image/png") => new Response(new Uint8Array(bytes), { headers: { "content-type": type } });

  it("asks for the style's static image with a pin at the centre", async () => {
    const { provider, calls } = mock(png(1200), png(10));
    const light = await provider.staticMap({ center: HOME, zoom: 16, width: 400, height: 240, mode: "light" });
    expect(light).toEqual({ ok: true, value: { bytes: expect.any(Uint8Array), contentType: "image/png" } });
    expect(light.ok && light.value.bytes.byteLength).toBe(1200);
    expect(calls[0]!.url.pathname).toBe("/tiles/v1/styles/default-light-standard/static/86.1272,25.4182,16/400x240.png");
    expect(calls[0]!.url.searchParams.get("marker")).toBe("86.1272,25.4182|red|scale:0.9");
    await provider.staticMap({ center: HOME, zoom: 14, width: 80, height: 80, mode: "dark" });
    expect(calls[1]!.url.pathname).toBe("/tiles/v1/styles/default-dark-standard/static/86.1272,25.4182,14/80x80.png");
  });

  it("refuses a non-image, an empty or a huge answer", async () => {
    const huge = png(STATIC_MAX_BYTES + 1);
    const failing = new Response("x", { headers: { "content-type": "image/png" } });
    vi.spyOn(failing, "arrayBuffer").mockRejectedValue(new Error("aborted"));
    const noType = new Response(new Uint8Array(5));
    noType.headers.delete("content-type");
    const { provider } = mock(png(10, "application/json"), png(0), huge, failing, noType);
    const ask = () => provider.staticMap({ center: HOME, zoom: 16, width: 400, height: 240, mode: "light" });
    for (let i = 0; i < 5; i++) expect(await ask()).toEqual({ ok: false, error: "bad_answer" });
  });

  it("styleUrl names the light and dark vector styles, without a key", () => {
    const { provider } = mock();
    expect(provider.styleUrl("light")).toBe("https://api.olamaps.io/tiles/vector/v1/styles/default-light-standard/style.json");
    expect(provider.styleUrl("dark")).toBe("https://api.olamaps.io/tiles/vector/v1/styles/default-dark-standard/style.json");
  });
});
