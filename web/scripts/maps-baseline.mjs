#!/usr/bin/env node
/*
 * P4-T01 — Ola Maps quality baseline (ADR-006, 05-external-services §4 "Ola quality baseline").
 *
 * For each place in scripts/maps-baseline-places.json: Autocomplete (biased to the city centre),
 * forward Geocode, and Reverse geocode of the best point found. Writes a Markdown table to fill
 * in by hand (Verdict column) and the raw JSON answers, outside the repo by default.
 *
 *   pnpm maps:baseline                 # → <tmp>/gharcare-maps-baseline/
 *   pnpm maps:baseline --out ./some/dir --places ./my-places.json
 *
 * Key: OLA_MAPS_API_KEY (or NEXT_PUBLIC_OLA_MAPS_API_KEY) from the environment or web/.env.local
 * (P0-T11). The key is never printed or written: it is removed from everything saved.
 * 15 places ≈ 45 calls, far inside the free tier.
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

const BASE = "https://api.olamaps.io/places/v1";
/** A result farther than this from the city centre is in the wrong place for our purposes. */
const FAR_KM = 15;
const PAUSE_MS = 400;
const TIMEOUT_MS = 15_000;

const { values: args } = parseArgs({ options: { out: { type: "string" }, places: { type: "string" } } });
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const key = (process.env.OLA_MAPS_API_KEY || process.env.NEXT_PUBLIC_OLA_MAPS_API_KEY || "").trim();
if (!key) {
  console.error("No Ola Maps key. Put OLA_MAPS_API_KEY=… in web/.env.local (owner task P0-T11), then run again.");
  process.exit(1);
}

const placesFile = args.places ?? path.join(import.meta.dirname, "maps-baseline-places.json");
const { cities, places } = JSON.parse(readFileSync(placesFile, "utf8"));
const outDir = path.resolve(args.out ?? path.join(tmpdir(), "gharcare-maps-baseline"));
mkdirSync(path.join(outDir, "raw"), { recursive: true });

const redact = (text) => text.split(key).join("<api_key>");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** One GET to the Places API. Never throws: network errors come back as status 0. */
async function call(endpoint, params) {
  const url = new URL(`${BASE}/${endpoint}`);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  url.searchParams.set("api_key", key);
  const started = performance.now();
  try {
    const res = await fetch(url, { headers: { "X-Request-Id": randomUUID() }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const text = await res.text();
    const ms = Math.round(performance.now() - started);
    try {
      return { status: res.status, ms, json: JSON.parse(text) };
    } catch {
      return { status: res.status, ms, body: redact(text.slice(0, 300)) };
    }
  } catch (error) {
    return { status: 0, ms: Math.round(performance.now() - started), error: redact(String(error?.message ?? error)) };
  }
}

// The response shapes aren't in Ola's guides, so read them loosely and keep the raw JSON.
const listOf = (json, names) => names.map((n) => json?.[n]).find(Array.isArray) ?? [];

/** The first {lat,lng} / {latitude,longitude} found inside an item (breadth-first). */
function pointOf(item) {
  const queue = [item];
  while (queue.length) {
    const o = queue.shift();
    if (!o || typeof o !== "object") continue;
    const lat = o.lat ?? o.latitude;
    const lng = o.lng ?? o.lon ?? o.longitude;
    if (typeof lat === "number" && typeof lng === "number") return { lat, lng };
    queue.push(...Object.values(o));
  }
  return null;
}

const labelOf = (item) =>
  item?.description ?? item?.formatted_address ?? item?.name ?? item?.structured_formatting?.main_text ?? "(no label)";

function km(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const cell = (s) => String(s).replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
const failed = (r) =>
  r.status !== 200 ? `HTTP ${r.status}${r.error ? ` (${r.error})` : ""}` : r.json === undefined ? "HTTP 200, not JSON" : null;
const mapsLink = (p) => `[map](https://www.google.com/maps/search/?api=1&query=${p.lat.toFixed(6)},${p.lng.toFixed(6)})`;

const rows = [];
const latency = { autocomplete: [], geocode: [], "reverse-geocode": [] };
const statuses = {};
let autocompleteHits = 0;
let geocodeHits = 0;

for (const [index, place] of places.entries()) {
  const centre = cities[place.city];
  if (!centre) throw new Error(`Unknown city "${place.city}" for ${place.id}`);
  process.stdout.write(`${index + 1}/${places.length} ${place.id} … `);

  const ac = await call("autocomplete", { input: place.query, location: `${centre.lat},${centre.lng}` });
  await sleep(PAUSE_MS);
  const gc = await call("geocode", { address: place.query });
  await sleep(PAUSE_MS);

  const predictions = listOf(ac.json, ["predictions", "results"]).slice(0, 3);
  const geocoded = listOf(gc.json, ["geocodingResults", "results"])[0];
  const near = (item) => {
    const p = pointOf(item);
    return p && km(centre, p) <= FAR_KM ? p : null;
  };
  const best = predictions.map(near).find(Boolean) ?? (geocoded ? near(geocoded) : null);
  if (predictions.some(near)) autocompleteHits++;
  if (geocoded && near(geocoded)) geocodeHits++;

  let rg = null;
  if (best) {
    rg = await call("reverse-geocode", { latlng: `${best.lat.toFixed(6)},${best.lng.toFixed(6)}` });
    await sleep(PAUSE_MS);
  }
  const reversed = rg ? listOf(rg.json, ["results", "geocodingResults"])[0] : null;

  for (const [name, r] of [["autocomplete", ac], ["geocode", gc], ["reverse-geocode", rg]]) {
    if (!r) continue;
    latency[name].push(r.ms);
    statuses[`${name} ${r.status}`] = (statuses[`${name} ${r.status}`] ?? 0) + 1;
  }

  const describe = (item) => {
    const p = pointOf(item);
    return `${labelOf(item)}${p ? ` (${km(centre, p).toFixed(1)} km)` : " (no point)"}`;
  };
  rows.push(
    [
      index + 1,
      place.city,
      place.kind,
      place.query,
      failed(ac) ?? (predictions.length ? predictions.map(describe).join(" · ") : "— none"),
      failed(gc) ?? (geocoded ? describe(geocoded) : "— none"),
      rg ? (failed(rg) ?? (reversed ? labelOf(reversed) : "— none")) : "—",
      best ? mapsLink(best) : "—",
      "",
    ]
      .map(cell)
      .join(" | "),
  );
  writeFileSync(path.join(outDir, "raw", `${place.id}.json`), redact(JSON.stringify({ place, autocomplete: ac, geocode: gc, reverseGeocode: rg }, null, 2)));
  console.log(best ? "found" : "not found");
}

const median = (list) => {
  if (!list.length) return "—";
  const s = [...list].sort((a, b) => a - b);
  return `${s[Math.floor(s.length / 2)]} ms`;
};
const refused = Object.entries(statuses).filter(([k]) => / (401|403)$/.test(k));

const report = `# Ola Maps quality baseline — ${new Date().toISOString().slice(0, 10)}

Generated by \`web/scripts/maps-baseline.mjs\` (P4-T01). Distances are from the city centre; a
result more than ${FAR_KM} km away doesn't count as found. Fill in **Verdict** by hand: ✅ right
place · ⚠️ right area, wrong spot (> 300 m) · ❌ wrong or missing. Raw answers: \`raw/\`.

| # | City | Kind | Query | Autocomplete (top 3) | Geocode (top) | Reverse geocode of the best point | Open | Verdict |
|---|---|---|---|---|---|---|---|---|
${rows.map((r) => `| ${r} |`).join("\n")}

**Found within ${FAR_KM} km:** autocomplete ${autocompleteHits}/${places.length} · geocode ${geocodeHits}/${places.length}
**Median latency:** autocomplete ${median(latency.autocomplete)} · geocode ${median(latency.geocode)} · reverse ${median(latency["reverse-geocode"])}
**Answers:** ${Object.entries(statuses)
  .map(([k, n]) => `${k} ×${n}`)
  .join(" · ")}

Still to check by eye (05 §4): lane detail on the map at zoom 16–18 around the Begusarai and Patna points.
`;
writeFileSync(path.join(outDir, "baseline.md"), redact(report));
console.log(`\nReport: ${path.join(outDir, "baseline.md")}`);
if (refused.length) {
  console.error(`The key was refused (${refused.map(([k]) => k).join(", ")}). Check the key, and whether Ola only allows whitelisted domains for it.`);
  process.exit(2);
}
