/**
 * Cities from the overview; Begusarai is the pilot city. (Live areas: `service_areas`, P2-T01.)
 * `centre`: the town centre, for map search bias and the 15 km suggestion filter (P4-T02).
 */
export const CITIES = [
  { key: "begusarai", en: "Begusarai", hi: "बेगूसराय", pilot: true, centre: { lat: 25.4182, lng: 86.1272 } },
  { key: "patna", en: "Patna", hi: "पटना", pilot: false, centre: { lat: 25.5941, lng: 85.1376 } },
  { key: "samastipur", en: "Samastipur", hi: "समस्तीपुर", pilot: false, centre: { lat: 25.863, lng: 85.781 } },
  { key: "khagaria", en: "Khagaria", hi: "खगड़िया", pilot: false, centre: { lat: 25.5022, lng: 86.4671 } },
  { key: "muzaffarpur", en: "Muzaffarpur", hi: "मुज़फ़्फ़रपुर", pilot: false, centre: { lat: 26.1209, lng: 85.3647 } },
  { key: "darbhanga", en: "Darbhanga", hi: "दरभंगा", pilot: false, centre: { lat: 26.1542, lng: 85.8918 } },
] as const;

/** The key of a stored city name ("Begusarai", " patna ", "बेगूसराय"), or null for any other place. */
export function cityKeyOf(name: string | null | undefined): string | null {
  const value = name?.trim().toLowerCase();
  if (!value) return null;
  return CITIES.find((c) => c.en.toLowerCase() === value || c.hi === value)?.key ?? null;
}
