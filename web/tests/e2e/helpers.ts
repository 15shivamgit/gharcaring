import { createHmac, randomUUID } from "node:crypto";
import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import mysql from "mysql2/promise";

/** OTP accepted by the e2e server for +9199999XXXXX numbers (playwright.config.ts). */
export const TEST_OTP = "123456";

/** Random 10-digit number in the e2e-only range 99999XXXXX, avoiding the demo users (999990000x). */
export function randomTestNumber(): string {
  return `99999${String(100 + Math.floor(Math.random() * 99_900)).padStart(5, "0")}`;
}

/**
 * Logs in through the real UI; stops right after the OTP is accepted. Staff accounts need two-step
 * sign-in (P8-T04): unless `mfa: false`, an existing admin first gets the fixed e2e authenticator
 * key (ensureE2eStaffMfa) and the helper answers the code step too.
 */
export async function loginWithTestOtp(page: Page, tenDigits: string, next?: string, { mfa = true }: { mfa?: boolean } = {}) {
  const staff = mfa ? await ensureE2eStaffMfa(tenDigits) : false;
  await page.goto(`/en/login${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  await page.getByLabel("Mobile number").fill(tenDigits);
  await page.getByRole("button", { name: "Send OTP" }).click();
  await expect(page).toHaveURL(/\/en\/login\/verify/);
  await page.getByLabel("6-digit OTP").fill(TEST_OTP);
  if (staff) {
    await expect(page).toHaveURL(/\/en\/login\/two-factor(\?|$)/);
    await page.getByLabel("6-digit code").fill(e2eTotp());
  }
  // Past the OTP and the code step (staff without the step yet land on its setup page).
  await expect(page).not.toHaveURL(/\/en\/login\/(verify|continue|two-factor(\?|$))/);
}

/** The authenticator key every e2e staff account gets (e2e databases only, never a real one). */
export const E2E_MFA_SECRET = "e2e-only-staff-totp-key-0123456";
/** Its backup codes (each works once; ensureE2eStaffMfa puts them all back). */
export const E2E_MFA_BACKUP_CODES = Array.from({ length: 10 }, (_, i) => `e2eb${i}-k${i}x${i}z`);

/** RFC 6238 code for a raw key (a string = its UTF-8 bytes), as Better Auth's two-factor plugin computes it. */
export function e2eTotp(secret: string | Buffer = E2E_MFA_SECRET, at = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac("sha1", typeof secret === "string" ? Buffer.from(secret, "utf8") : secret).update(counter).digest();
  const offset = mac[mac.length - 1]! & 15;
  const value = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(value).padStart(6, "0");
}

/** Bytes of an authenticator setup key ("ABCD EFGH …", RFC 4648 base32). */
export function base32Bytes(key: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of key.replace(/[\s=]/g, "").toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

/**
 * Gives an existing admin account two-step sign-in with the fixed e2e key (encrypted with the
 * server's BETTER_AUTH_SECRET, like the plugin does). Returns whether the number is staff.
 */
export async function ensureE2eStaffMfa(tenDigits: string): Promise<boolean> {
  const [row] = await queryDb<{ id: string }>(
    "SELECT u.id FROM user u JOIN profiles p ON p.id = u.id WHERE u.phone_number = ? AND p.role = 'admin'",
    [`+91${tenDigits}`],
  );
  if (!row) return false;
  const key = process.env.BETTER_AUTH_SECRET;
  if (!key) throw new Error("BETTER_AUTH_SECRET is needed to give e2e staff two-step sign-in.");
  const { symmetricEncrypt } = await import("better-auth/crypto");
  const secret = await symmetricEncrypt({ key, data: E2E_MFA_SECRET });
  const backupCodes = await symmetricEncrypt({ key, data: JSON.stringify(E2E_MFA_BACKUP_CODES) });
  await queryDb(
    `INSERT INTO two_factor (id, secret, backup_codes, user_id, verified) VALUES (?, ?, ?, ?, 1)
     ON DUPLICATE KEY UPDATE secret = VALUES(secret), backup_codes = VALUES(backup_codes), verified = 1,
       failed_verification_count = 0, locked_until = NULL`,
    [randomUUID(), secret, backupCodes, row.id],
  );
  await queryDb("UPDATE user SET two_factor_enabled = 1 WHERE id = ?", [row.id]);
  return true;
}

/** Fills the profile step (name + consent). */
/** The sign-up step's privacy checkbox (the optional message choices are checkboxes too, P8-T01). */
export const PRIVACY_CONSENT = /^I agree that GharCare/;

export async function completeProfile(page: Page, name = "Test User") {
  await page.getByLabel("Full name").fill(name);
  await page.getByRole("checkbox", { name: PRIVACY_CONSENT }).check();
  await page.getByRole("button", { name: "Continue" }).click();
}

/**
 * Visible form field by its exact label. Next keeps recently visited pages mounted but hidden
 * (back/forward state), so an earlier form with the same label can still be in the DOM.
 */
export function field(page: Page, label: string) {
  return page.getByLabel(label, { exact: true }).filter({ visible: true });
}

/** Direct DB access for e2e checks (the test MySQL from .env.local or CI). */
export async function queryDb<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  if (!process.env.DATABASE_URL) process.loadEnvFile(".env.local");
  const db = await mysql.createConnection(process.env.DATABASE_URL!);
  try {
    const [rows] = await db.query(sql, params);
    return rows as T[];
  } finally {
    await db.end();
  }
}

/**
 * An active service area around `spot` (P4-T05: a pinned address books only inside one). Tests that
 * move an address to a far random spot add one there and remove it at the end.
 */
export async function serviceAreaAt(spot: { latitude: number; longitude: number }, radiusKm = 20): Promise<string> {
  const [row] = await queryDb<{ id: string }>("SELECT UUID() AS id");
  await queryDb("INSERT INTO service_areas (id, city, center_lat, center_lng, radius_km, is_active) VALUES (?, 'Begusarai', ?, ?, ?, 1)", [
    row!.id,
    spot.latitude.toFixed(6),
    spot.longitude.toFixed(6),
    radiusKm,
  ]);
  return row!.id;
}

export async function removeServiceArea(id: string | undefined): Promise<void> {
  if (id) await queryDb("DELETE FROM service_areas WHERE id = ?", [id]);
}

/**
 * A test number no profile has yet. A long-lived local database fills up with earlier runs' users
 * (over a thousand), and signing in as one of them skips the role choice; CI starts empty.
 */
export async function unusedTestNumber(): Promise<string> {
  for (;;) {
    const phone = randomTestNumber();
    if ((await queryDb("SELECT 1 FROM profiles WHERE phone = ?", [`+91${phone}`])).length === 0) return phone;
  }
}

/** A plain PNG drawn in the page, for the camera / photo inputs (a selfie, an ID side). */
export async function photo(page: Page, name: string) {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 1200;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#c8a27a";
    ctx.fillRect(0, 0, 900, 1200);
    ctx.fillStyle = "#3b2a1a";
    ctx.fillRect(200, 300, 500, 600);
    return canvas.toDataURL("image/png");
  });
  return { name, mimeType: "image/png", buffer: Buffer.from(dataUrl.split(",")[1]!, "base64") };
}

/** No sideways page scroll (AC-T17's 360 px pass); wide tables scroll inside their own box. */
export async function expectNoSidewaysScroll(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: `sideways scroll on ${page.url()}` })
    .toBeLessThanOrEqual(0);
}

/** A signed-up staff member (name + consent done) with this staff role and cities (AC-T01); returns the 10 digits. */
export async function staffMember(role: string, cities: string[], name: string): Promise<string> {
  const phone = await unusedTestNumber();
  const id = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, name, `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', ?, '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`, name]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, ?, ?)", [id, role, JSON.stringify(cities)]);
  return phone;
}

export async function bookingsOf(phone: string) {
  return queryDb<{ id: string; code: string; status: string; cancel_reason: string | null; cancellation_fee_paise: number }>(
    "SELECT b.id, b.code, b.status, b.cancel_reason, b.cancellation_fee_paise FROM bookings b JOIN profiles p ON p.id = b.customer_id WHERE p.phone = ? ORDER BY b.id",
    [`+91${phone}`],
  );
}

/** Where `customerWithAddress` pins the address (Begusarai; no test partner waits near it). */
export const HOME_PIN = { latitude: 25.4182, longitude: 86.1272 };

/** Sets the address form's pin with "Use my current location" (P4-T04: a pin is required). */
export async function pinWithGps(page: Page, at = HOME_PIN) {
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ ...at, accuracy: 20 });
  const picker = page.getByTestId("location-picker").filter({ visible: true });
  await picker.getByTestId("use-location").click();
  await expect(picker.locator('input[name="lat"]')).toHaveValue(String(at.latitude));
}

/** New customer with one saved (default) address — i.e. a "returning customer". */
export async function customerWithAddress(page: Page): Promise<string> {
  const phone = await unusedTestNumber();
  await loginWithTestOtp(page, phone);
  await page.getByRole("button", { name: /I need a service/ }).click();
  await completeProfile(page, "Ravi Kumar");
  await expect(page).toHaveURL(/\/en\/app$/);
  await page.goto("/en/app/addresses/new");
  await pinWithGps(page);
  await field(page, "House / flat no., building, street").fill("Ward 12, Near Durga Mandir");
  await field(page, "Area / locality").fill("Vishnupur");
  await field(page, "PIN code").fill("851101");
  await page.getByRole("button", { name: "Save address" }).click();
  await expect(page).toHaveURL(/\/en\/app\/addresses$/);
  return phone;
}

const openSlot = (page: Page) => page.locator('label:has(input[name="timeSlot"]:not([disabled]))').first();

/** Books AC Repair through the wizard, with a photo of the problem if given; returns the booking id from the detail URL. */
export async function bookAc(page: Page, problem?: Awaited<ReturnType<typeof photo>>): Promise<string> {
  await page.goto("/en/app/book/ac-repair");
  await page.getByRole("button", { name: "Not cooling", exact: true }).click();
  if (problem) {
    await page.locator('input[type="file"]').setInputFiles(problem);
    await expect(page.getByTestId("problem-photo")).toHaveCount(1);
  }
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/address$/);
  await expect(page.getByRole("radio", { name: /Ward 12/ })).toBeChecked();
  await page.getByRole("button", { name: "Continue" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/slot$/);
  await openSlot(page).click();
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await expect(page).toHaveURL(/\/en\/app\/bookings\/[0-9a-f-]{36}\?booked=1$/);
  return page.url().match(/bookings\/([0-9a-f-]{36})/)![1]!;
}

/**
 * Books an AC repair as a fresh customer in a separate browser context, so a staff test never
 * depends on what other tests (or the order they run in) left behind. CI starts with an empty DB.
 * `cancelled: true` then marks it cancelled directly in MySQL.
 */
export async function seedBooking(browser: Browser, { cancelled = false } = {}): Promise<{ id: string; phone: string }> {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const phone = await customerWithAddress(page);
    const id = await bookAc(page);
    if (cancelled) {
      await queryDb("UPDATE bookings SET status = 'cancelled', cancelled_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ?", [id]);
    }
    return { id, phone };
  } finally {
    await context.close();
  }
}

/**
 * Staff assign `name` on the open booking page. Tests share the demo technicians and the first free
 * slot, so another test can give them a job in this slot at any moment, also after the list was
 * drawn: the server then refuses and asks for a reason.
 */
export async function assignTechnician(admin: Page, name: string) {
  await admin.getByRole("button", { name: "Assign technician" }).click();
  const picker = admin.getByRole("dialog", { name: "Choose a technician" });
  await picker.getByRole("radio", { name: new RegExp(name) }).check();
  const reason = picker.getByLabel("Reason to assign anyway");
  await expect(async () => {
    if (await reason.isVisible()) await reason.fill("e2e: another test's job is in this slot");
    const assign = picker.getByRole("button", { name: "Assign", exact: true }); // "Saving…" while it is sent
    if (await assign.isVisible()) await assign.click();
    await expect(picker).toBeHidden({ timeout: 5_000 });
  }).toPass({ timeout: 40_000 });
}

/** A new technician's first partner screen is the language picker (FR-M-17, P3-T12): pick one. */
export async function pickPartnerLanguage(page: Page, locale: "en" | "hi" = "en") {
  await expect(page).toHaveURL(/\/partner\/language$/);
  await page.getByTestId(`language-${locale}`).click();
}

/** A partner approved directly in MySQL (P3-T05 has its own test); returns their user id. */
export async function approvedPartner(page: Page, name = "Raju Sharma"): Promise<string> {
  const phone = await unusedTestNumber();
  await loginWithTestOtp(page, phone);
  await page.getByRole("button", { name: /I'm a technician/ }).click();
  await completeProfile(page, name);
  await pickPartnerLanguage(page);
  await expect(page).toHaveURL(/\/en\/partner\/onboarding\/personal$/);
  const [row] = await queryDb<{ id: string }>("SELECT id FROM profiles WHERE phone = ?", [`+91${phone}`]);
  await queryDb(
    "UPDATE mechanics SET status = 'approved', submitted_at = NOW(3), reviewed_at = NOW(3), base_city = 'Begusarai' WHERE id = ?",
    [row!.id],
  );
  return row!.id;
}

/**
 * Whether this server has maps configured (P4-T09): the static map route answers 503 without the
 * server key (CI) and a picture with it (a local .env.local). Needs a signed-in page.
 */
export async function mapsConfigured(page: Page): Promise<boolean> {
  return (await page.request.get("/api/maps/static?lat=25.4182&lng=86.1272")).status() !== 503;
}

/**
 * A blank map style in place of Ola's (P5-T08): MapLibre then draws only its own layers and markers,
 * with no Ola call, so a spec can check them in CI (built with a dummy browser key) and locally (where
 * Ola refuses the real key from :3200). Every other Ola request answers 404.
 */
export async function stubMapStyle(context: BrowserContext) {
  await context.route("https://api.olamaps.io/**", (route) =>
    new URL(route.request().url()).pathname.endsWith("/style.json")
      ? route.fulfill({ json: { version: 8, sources: {}, layers: [{ id: "blank", type: "background", paint: { "background-color": "#e8eef5" } }] } })
      : route.fulfill({ status: 404, body: "" }),
  );
}

/** The static map preview of a pin (P4-T09): shown and loaded with maps on, absent without. */
export async function expectStaticMap(page: Page, on: boolean, pin: { latitude: number; longitude: number }) {
  const map = page.getByTestId("static-map");
  if (!on) return expect(map).toHaveCount(0);
  await map.scrollIntoViewIfNeeded();
  const img = map.getByRole("img", { name: "Map with the pin for this address" });
  await expect(img).toHaveAttribute("src", new RegExp(`lat=${pin.latitude}&lng=${pin.longitude}&`.replaceAll(".", "\\.")));
  await expect.poll(() => img.evaluate((i: HTMLImageElement) => (i.complete ? i.naturalWidth : 0))).toBeGreaterThan(0);
}
