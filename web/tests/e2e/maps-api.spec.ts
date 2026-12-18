import { expect, test } from "@playwright/test";
import { loginWithTestOtp, unusedTestNumber } from "./helpers";

/*
 * P4-T02 (05 §4 "Maps provider layer"): the /api/maps/* routes on the running server. Signed out
 * → 401; bad input → 400. With the server key (local .env.local) Ola answers; without it (CI) the
 * routes answer 503 MAPS_UNAVAILABLE — both are checked strictly, whichever this server has.
 */

const BEGUSARAI = "lat=25.4182&lng=86.1272";

test("maps routes: signed-out 401, bad input 400, answers or 503 when maps are off", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "server routes: one project is enough");
  test.setTimeout(90_000);
  for (const path of ["/api/maps/autocomplete?city=begusarai&q=kali", `/api/maps/reverse?${BEGUSARAI}`, `/api/maps/static?${BEGUSARAI}`]) {
    const res = await page.request.get(path);
    expect(res.status(), path).toBe(401);
    expect(res.headers()["cache-control"]).toBe("private, no-store");
  }

  await loginWithTestOtp(page, await unusedTestNumber(), "/en/app");
  for (const path of ["/api/maps/autocomplete?city=delhi&q=kali", "/api/maps/autocomplete?city=begusarai&q=ab", "/api/maps/reverse?lat=51.5&lng=-0.1", "/api/maps/static?lat=25.4&lng=86.1&zoom=20"]) {
    const res = await page.request.get(path);
    expect(res.status(), path).toBe(400);
    expect(await res.json()).toEqual({ error: "VALIDATION" });
  }

  const search = await page.request.get("/api/maps/autocomplete?city=begusarai&q=Begusarai%20Junction");
  if (search.status() === 503) {
    // No server key here (CI): every route says maps are off.
    expect(await search.json()).toEqual({ error: "MAPS_UNAVAILABLE" });
    for (const path of [`/api/maps/reverse?${BEGUSARAI}`, `/api/maps/static?${BEGUSARAI}`]) expect((await page.request.get(path)).status(), path).toBe(503);
    return;
  }
  expect(search.status()).toBe(200);
  expect(search.headers()["cache-control"]).toBe("private, max-age=300");
  const { suggestions } = (await search.json()) as { suggestions: { title: string; distanceM: number }[] };
  expect(suggestions.length).toBeGreaterThan(0);
  expect(suggestions.length).toBeLessThanOrEqual(5);
  expect(suggestions.map((s) => s.title).join(" | ")).toMatch(/Begusarai Junction/);
  expect(suggestions.every((s, i) => s.distanceM <= 15_000 && (i === 0 || s.distanceM >= suggestions[i - 1]!.distanceM))).toBe(true);

  const reverse = await page.request.get("/api/maps/reverse?lat=25.4189&lng=86.1352");
  expect(reverse.status()).toBe(200);
  const { place } = (await reverse.json()) as { place: { area: string; pincode: string } | null };
  expect(place).toMatchObject({ pincode: expect.stringMatching(/^8511\d\d$/) });
  expect(place!.area).not.toBe("");

  const image = await page.request.get(`/api/maps/static?${BEGUSARAI}&w=320&h=160&mode=dark`);
  expect(image.status()).toBe(200);
  expect(image.headers()["content-type"]).toBe("image/png");
  expect(image.headers()["cache-control"]).toBe("private, max-age=86400");
  expect((await image.body()).subarray(1, 4).toString()).toBe("PNG");
});
