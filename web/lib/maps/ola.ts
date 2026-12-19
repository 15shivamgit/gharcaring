import { decodePolyline } from "./geo";
import { olaStyleUrl } from "./style";
import type { LatLng, MapMode, MapsError, MapsProvider, MapsResult, PlaceArea, Route, RouteStep, StaticMapRequest, Suggestion } from "./provider";

/*
 * Ola Maps (ADR-006) behind the MapsProvider interface (P4-T02, 05 §4 "Maps provider layer"):
 *   autocomplete  GET  /places/v1/autocomplete?input&location
 *   reverse       GET  /places/v1/reverse-geocode?latlng
 *   directions    POST /routing/v1/directions?origin&destination
 *   static map    GET  /tiles/v1/styles/default-{mode}-standard/static/{lng},{lat},{zoom}/{w}x{h}.png?marker
 *   style         GET  /tiles/vector/v1/styles/default-{mode}-standard/style.json (browser, public key)
 * The server key goes in `api_key` and never into an answer or a log. 8 s timeout per call.
 */

export const OLA_BASE = "https://api.olamaps.io";
export const OLA_TIMEOUT_MS = 8_000;
/** A static map bigger than this is not what we asked for. */
export const STATIC_MAX_BYTES = 2_000_000;

type Fetch = typeof fetch;
type Answer = { ok: true; response: Response } | { ok: false; error: MapsError };

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const latlng = (p: LatLng) => `${p.lat},${p.lng}`;

export function createOlaProvider(key: string, { fetchImpl = fetch }: { fetchImpl?: Fetch } = {}): MapsProvider {
  async function request(path: string, params: Record<string, string>, method: "GET" | "POST" = "GET"): Promise<Answer> {
    const url = new URL(path, OLA_BASE);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    url.searchParams.set("api_key", key);
    let response: Response;
    try {
      response = await fetchImpl(url, { method, headers: { "X-Request-Id": crypto.randomUUID() }, signal: AbortSignal.timeout(OLA_TIMEOUT_MS), cache: "no-store" });
    } catch (error) {
      // AbortSignal.timeout rejects with a DOMException named TimeoutError.
      return { ok: false, error: (error as { name?: unknown } | null)?.name === "TimeoutError" ? "timeout" : "network" };
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return { ok: false, error: `http_${response.status}` };
    }
    return { ok: true, response };
  }

  async function json(path: string, params: Record<string, string>, method?: "GET" | "POST"): Promise<MapsResult<Record<string, unknown>>> {
    const answer = await request(path, params, method);
    if (!answer.ok) return answer;
    const body: unknown = await answer.response.json().catch(() => null);
    return body !== null && typeof body === "object" && !Array.isArray(body) ? { ok: true, value: body as Record<string, unknown> } : { ok: false, error: "bad_answer" };
  }

  return {
    async autocomplete(query, near) {
      const answer = await json("/places/v1/autocomplete", { input: query, location: latlng(near) });
      if (!answer.ok) return answer;
      const predictions = Array.isArray(answer.value.predictions) ? answer.value.predictions : [];
      const suggestions: Suggestion[] = [];
      for (const p of predictions as Record<string, unknown>[]) {
        const location = (p?.geometry as { location?: { lat?: unknown; lng?: unknown } } | undefined)?.location;
        const lat = num(location?.lat);
        const lng = num(location?.lng);
        const id = text(p?.place_id);
        const formatting = (p?.structured_formatting ?? {}) as Record<string, unknown>;
        const title = text(formatting.main_text) || text(p?.description);
        if (lat === null || lng === null || !id || !title) continue;
        suggestions.push({ id, title, subtitle: text(formatting.secondary_text), lat, lng });
      }
      return { ok: true, value: suggestions };
    },

    async reverseGeocode(point) {
      const answer = await json("/places/v1/reverse-geocode", { latlng: latlng(point) });
      if (!answer.ok) return answer;
      const first = (Array.isArray(answer.value.results) ? answer.value.results[0] : undefined) as { address_components?: unknown } | undefined;
      if (!first) return { ok: true, value: null };
      const parts = (Array.isArray(first.address_components) ? first.address_components : []) as { types?: unknown; long_name?: unknown }[];
      const part = (type: string) => text(parts.find((c) => Array.isArray(c?.types) && c.types.includes(type))?.long_name);
      const locality = part("locality");
      const place: PlaceArea = {
        // The first result is often a shop; the area is in its components (baseline, 05 §4).
        area: part("neighborhood") || part("sublocality") || locality,
        locality,
        district: part("administrative_area_level_2"),
        pincode: /^\d{6}$/.test(part("postal_code")) ? part("postal_code") : "",
      };
      return { ok: true, value: place.area || place.locality || place.district || place.pincode ? place : null };
    },

    async directions(from, to) {
      // Technicians ride two-wheelers (05 §4).
      const answer = await json("/routing/v1/directions", { origin: latlng(from), destination: latlng(to), mode: "bike" }, "POST");
      if (!answer.ok) return answer;
      const route = (Array.isArray(answer.value.routes) ? answer.value.routes[0] : undefined) as { legs?: unknown; overview_polyline?: unknown } | undefined;
      if (!route) return { ok: true, value: null };
      const legs = (Array.isArray(route.legs) ? route.legs : []) as { distance?: unknown; duration?: unknown; steps?: unknown }[];
      const path = decodePolyline(text(route.overview_polyline));
      if (!legs.length || path.length < 2) return { ok: false, error: "bad_answer" };
      let distanceM = 0;
      let durationS = 0;
      const steps: RouteStep[] = [];
      for (const leg of legs) {
        // Turns are a bonus: a step without a maneuver or a point is left out, not a bad answer.
        for (const step of (Array.isArray(leg?.steps) ? leg.steps : []) as { maneuver?: unknown; start_location?: { lat?: unknown; lng?: unknown } }[]) {
          const lat = num(step?.start_location?.lat);
          const lng = num(step?.start_location?.lng);
          const maneuver = text(step?.maneuver);
          if (lat !== null && lng !== null && maneuver) steps.push({ maneuver, at: { lat, lng } });
        }
        const distance = num(leg?.distance);
        const duration = num(leg?.duration);
        if (distance === null || duration === null) return { ok: false, error: "bad_answer" };
        distanceM += distance;
        durationS += duration;
      }
      const value: Route = { distanceM: Math.round(distanceM), durationS: Math.round(durationS), path, steps };
      return { ok: true, value };
    },

    async staticMap({ center, zoom, width, height, mode }: StaticMapRequest) {
      const path = `/tiles/v1/styles/${style(mode)}/static/${center.lng},${center.lat},${zoom}/${width}x${height}.png`;
      const answer = await request(path, { marker: `${center.lng},${center.lat}|red|scale:0.9` });
      if (!answer.ok) return answer;
      const contentType = answer.response.headers.get("content-type") ?? "";
      const bytes = new Uint8Array(await answer.response.arrayBuffer().catch(() => new ArrayBuffer(0)));
      if (!contentType.startsWith("image/") || bytes.byteLength === 0 || bytes.byteLength > STATIC_MAX_BYTES) return { ok: false, error: "bad_answer" };
      return { ok: true, value: { bytes, contentType } };
    },

    styleUrl: olaStyleUrl,
  };
}

function style(mode: MapMode): string {
  return mode === "dark" ? "default-dark-standard" : "default-light-standard";
}
