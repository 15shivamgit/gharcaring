/** Cities from the overview; Begusarai is the pilot city. (Live areas: `service_areas`, P2-T01.) */
export const CITIES = [
  { key: "begusarai", en: "Begusarai", hi: "बेगूसराय", pilot: true },
  { key: "patna", en: "Patna", hi: "पटना", pilot: false },
  { key: "samastipur", en: "Samastipur", hi: "समस्तीपुर", pilot: false },
  { key: "khagaria", en: "Khagaria", hi: "खगड़िया", pilot: false },
  { key: "muzaffarpur", en: "Muzaffarpur", hi: "मुज़फ़्फ़रपुर", pilot: false },
  { key: "darbhanga", en: "Darbhanga", hi: "दरभंगा", pilot: false },
] as const;

/** The key of a stored city name ("Begusarai", " patna ", "बेगूसराय"), or null for any other place. */
export function cityKeyOf(name: string | null | undefined): string | null {
  const value = name?.trim().toLowerCase();
  if (!value) return null;
  return CITIES.find((c) => c.en.toLowerCase() === value || c.hi === value)?.key ?? null;
}
