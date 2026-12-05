/**
 * India's bounding box: a plausibility check for typed-in or GPS coordinates (store pins,
 * mechanics' last-known location). Not a serviceability check — that is `service_areas`.
 */
export const INDIA_BOUNDS = { lat: { min: 6, max: 37.5 }, lng: { min: 68, max: 97.5 } } as const;
