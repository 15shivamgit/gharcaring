import { expect, test, type Page } from "@playwright/test";
import { completeProfile, field, loginWithTestOtp, mapsConfigured, queryDb, unusedTestNumber } from "./helpers";

/*
 * P4-T03 (05 §4 "Location picker"): the pin picker on the address form. GPS → pin → saved with the
 * address, and `address_pin_set` recorded (never the address). With the keys (local .env.local)
 * the map loads, search finds a landmark and what's at the pin fills Area / PIN; without them (CI)
 * the picker says the map isn't available and GPS still sets the pin. MapLibre's chunk is fetched
 * on this screen only.
 */

const VISHNUPUR = { latitude: 25.4182, longitude: 86.1272 };

/** cacheComponents keeps a visited page mounted but hidden: only look at the one on screen. */
const shown = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });

async function newCustomer(page: Page) {
  const phone = await unusedTestNumber();
  await loginWithTestOtp(page, phone);
  await page.getByRole("button", { name: /I need a service/ }).click();
  await completeProfile(page, "Ravi Kumar");
  await expect(page).toHaveURL(/\/en\/app$/);
  return phone;
}

/**
 * Whether the map came up: the centre pin once the style loaded, or the "not available" note — no
 * browser key in this build (CI), or Ola refused it (the key only allows our domains + the
 * owner's localhost port).
 */
async function mapReady(page: Page): Promise<boolean> {
  await expect(shown(page, "centre-pin").or(shown(page, "map-unavailable"))).toBeVisible({ timeout: 20_000 });
  return (await shown(page, "centre-pin").count()) > 0;
}

/** Whether this build has the browser key: without it the server HTML already says "no map". */
async function keyBuiltIn(page: Page): Promise<boolean> {
  return !(await (await page.request.get("/en/app/addresses/new")).text()).includes('data-testid="map-unavailable"');
}

async function pinEvents(page: Page) {
  const anon = await page.evaluate(() => localStorage.getItem("gc-anon-id"));
  const rows = await queryDb<{ props: string | Record<string, unknown> }>("SELECT props FROM analytics_events WHERE event = 'address_pin_set' AND anon_id = ?", [anon]);
  return rows.map((r) => (typeof r.props === "string" ? JSON.parse(r.props) : r.props));
}

async function savedPin(phone: string) {
  const rows = await queryDb<{ lat: string | null; lng: string | null; area: string; pincode: string }>(
    "SELECT a.lat, a.lng, a.area, a.pincode FROM addresses a JOIN profiles p ON p.id = a.user_id WHERE p.phone = ? AND a.deleted_at IS NULL",
    [`+91${phone}`],
  );
  return rows.map((r) => ({ ...r, lat: r.lat === null ? null : Number(r.lat), lng: r.lng === null ? null : Number(r.lng) }));
}

test("GPS sets the pin; the address is saved with it and the pin event recorded; edit opens on it", async ({ page, context }) => {
  test.slow();
  const phone = await newCustomer(page);
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ ...VISHNUPUR, accuracy: 20 });
  const maps = await mapsConfigured(page);

  await page.goto("/en/app/addresses/new");
  const picker = shown(page, "location-picker");
  await expect(picker.getByRole("heading", { name: "Pin your exact location" })).toBeVisible();
  await expect(shown(page, "pin-status")).toHaveText("No pin yet — use your location, search, or move the map.");
  await mapReady(page);

  await shown(page, "use-location").click();
  await expect(shown(page, "pin-status")).toContainText("Pin set");
  if (maps) {
    // What's at the pin fills the empty Area / PIN (Ola's reverse geocode).
    await expect(shown(page, "pin-status")).toContainText(/Pin set near .*85\d{4}/);
    await expect(field(page, "PIN code")).toHaveValue(/^85\d{4}$/);
    await expect(field(page, "Area / locality")).not.toHaveValue("");
  } else {
    await expect(field(page, "PIN code")).toHaveValue("");
  }
  await field(page, "House / flat no., building, street").fill("Ward 12, Near Durga Mandir");
  if (!maps) {
    await field(page, "Area / locality").fill("Vishnupur");
    await field(page, "PIN code").fill("851101");
  }
  await page.getByRole("button", { name: "Save address" }).click();
  await expect(page).toHaveURL(/\/en\/app\/addresses$/);

  const [address] = await savedPin(phone);
  expect(address).toMatchObject({ lat: VISHNUPUR.latitude, lng: VISHNUPUR.longitude });
  await expect.poll(() => pinEvents(page)).toEqual([{ method: "gps", outcome: "no_search", city: "begusarai" }]);

  // The edit screen opens on the saved pin and keeps it.
  await shown(page, "address-card").getByRole("link", { name: /Edit/ }).click();
  await expect(shown(page, "pin-status")).toHaveText("Pin set.");
  await field(page, "Landmark (optional)").fill("Near Durga Mandir");
  await page.getByRole("button", { name: "Save address" }).click();
  await expect(page).toHaveURL(/\/en\/app\/addresses$/);
  expect((await savedPin(phone))[0]).toMatchObject({ lat: VISHNUPUR.latitude, lng: VISHNUPUR.longitude });
  expect(await pinEvents(page)).toHaveLength(1);
});

test("with the map: search a landmark, pick it, nudge the map; without it: a note and no search", async ({ page }) => {
  test.slow();
  const phone = await newCustomer(page);
  await page.goto("/en/app/addresses/new");
  if (!(await mapReady(page))) {
    await expect(shown(page, "map-unavailable")).toContainText("The map isn't available right now.");
    await expect(shown(page, "place-search")).toHaveCount(0);
    await expect(shown(page, "use-location")).toBeVisible();
    return;
  }

  // A short query does nothing; a landmark gives suggestions within the city.
  const search = shown(page, "place-search");
  await search.fill("Begusarai Junction");
  const options = shown(page, "place-option");
  await expect(options.first()).toBeVisible();
  await expect(shown(page, "search-note")).toContainText(/places? found/);
  await search.press("ArrowDown");
  await search.press("Enter");
  await expect(search).toHaveValue(/Begusarai/);
  await expect(options).toBeHidden();
  await expect(shown(page, "pin-status")).toContainText("Pin set");
  const picked = await shown(page, "location-picker").locator('input[name="lat"]').inputValue();

  // Drag the map a little: the pin follows the map's centre.
  const box = (await shown(page, "map-view").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 60, { steps: 8 });
  await page.mouse.up();
  await expect(shown(page, "location-picker").locator('input[name="lat"]')).not.toHaveValue(picked);

  await field(page, "House / flat no., building, street").fill("Station Road");
  await field(page, "Area / locality").fill("Station Road");
  await field(page, "PIN code").fill("851101");
  await page.getByRole("button", { name: "Save address" }).click();
  await expect(page).toHaveURL(/\/en\/app\/addresses$/);
  const [address] = await savedPin(phone);
  expect(Math.abs(address!.lat! - 25.42)).toBeLessThan(0.1);
  await expect.poll(() => pinEvents(page)).toEqual([{ method: "drag", outcome: "found", city: "begusarai" }]);
});

test("MapLibre is fetched only on the map screen", async ({ page }) => {
  test.slow();
  await newCustomer(page);
  const scripts: string[] = [];
  page.on("response", async (res) => {
    if (res.request().resourceType() === "script" && res.ok()) scripts.push((await res.text().catch(() => "")).includes("maplibregl-") ? res.url() : "");
  });
  for (const path of ["/en/app", "/en/app/book/ac-repair", "/en/app/addresses"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
  }
  expect(scripts.filter(Boolean)).toEqual([]);

  // With the browser key the map screen fetches it (even if Ola then refuses the key); without, never.
  const withKey = await keyBuiltIn(page);
  await page.goto("/en/app/addresses/new");
  await mapReady(page);
  if (withKey) await expect.poll(() => scripts.filter(Boolean).length).toBeGreaterThan(0);
  else expect(scripts.filter(Boolean)).toEqual([]);
});
