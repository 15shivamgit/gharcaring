/**
 * Static service list used until the catalog moves to the database (P2-T01).
 * Fees are the prototype's indicative values (PARKING-LOT Q4) and are in paise.
 */
export const SERVICES = [
  { slug: "ac-repair", key: "ac", feePaise: 19900 },
  { slug: "fridge-repair", key: "fridge", feePaise: 14900 },
  { slug: "ro-service", key: "ro", feePaise: 9900 },
  { slug: "geyser-repair", key: "geyser", feePaise: 14900 },
  { slug: "induction-repair", key: "induction", feePaise: 14900 },
  { slug: "washing-machine-repair", key: "washingMachine", feePaise: 19900 },
] as const;

export type Service = (typeof SERVICES)[number];
export type ServiceKey = Service["key"];

export function findService(slug: string): Service | undefined {
  return SERVICES.find((s) => s.slug === slug);
}

/** Cities from the overview; Begusarai is the pilot city. */
export const CITIES = [
  { key: "begusarai", en: "Begusarai", hi: "बेगूसराय", pilot: true },
  { key: "patna", en: "Patna", hi: "पटना", pilot: false },
  { key: "samastipur", en: "Samastipur", hi: "समस्तीपुर", pilot: false },
  { key: "khagaria", en: "Khagaria", hi: "खगड़िया", pilot: false },
  { key: "muzaffarpur", en: "Muzaffarpur", hi: "मुज़फ़्फ़रपुर", pilot: false },
  { key: "darbhanga", en: "Darbhanga", hi: "दरभंगा", pilot: false },
] as const;
