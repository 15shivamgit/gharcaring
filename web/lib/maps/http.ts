import { countIntegrationError } from "@/lib/system/counters";

/*
 * Answers of the /api/maps/* routes (P4-T02, 05 §4): JSON, private to the signed-in user. The
 * vendor's error code is logged, never what was searched or where.
 */

export function mapsJson(body: unknown, status = 200, maxAge = 0): Response {
  return Response.json(body, { status, headers: { "Cache-Control": maxAge > 0 ? `private, max-age=${maxAge}` : "private, no-store" } });
}

export function mapsUnavailable(route: string, error: string | null): Response {
  if (error) {
    console.warn(`[maps] ${route} failed: ${error}`);
    void countIntegrationError("maps"); // Integrations health (AC-T16)
  }
  return mapsJson({ error: "MAPS_UNAVAILABLE" }, 503);
}
