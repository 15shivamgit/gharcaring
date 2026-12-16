import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { loginWithTestOtp, queryDb, unusedTestNumber } from "./helpers";

/*
 * AC-T20 (09 §7.9): theme & branding. A content editor switches the colour preset to Royal Blue:
 * the live site's colours (CSS variables, footer, browser theme-color, manifest) change, with no
 * layout shift and nothing moved. A Holi accent running now changes the orange. A logo and an app
 * icon from the media library: the header shows the logo, the favicon / manifest point to the
 * generated icons, which are PNGs of the right size. Everything is put back through the form.
 *
 * Its own Playwright project after "menus" ("theme"): the theme changes every page.
 */

test.describe.configure({ mode: "serial" });

const RAND = Math.random().toString(36).slice(2, 8);
type Row = Record<string, unknown>;
let saved: Row[] = [];

async function contentEditor(): Promise<string> {
  const phone = await unusedTestNumber();
  const id = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, "Theme Editor", `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', ?, '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`, "Theme Editor"]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, ?, ?)", [id, "content_editor", JSON.stringify(["Begusarai"])]);
  return phone;
}

/** A square picture drawn in the browser (navy tile, orange square). */
async function picture(page: Page, side: number): Promise<Buffer> {
  const base64 = await page.evaluate((s) => {
    const canvas = document.createElement("canvas");
    canvas.width = s;
    canvas.height = s;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#1f3a5f";
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = "#f28c28";
    ctx.fillRect(s / 4, s / 4, s / 2, s / 2);
    return canvas.toDataURL("image/png").split(",")[1]!;
  }, side);
  return Buffer.from(base64, "base64");
}

async function upload(page: Page, name: string, side: number): Promise<string> {
  // Disabled until hydrated (and while an upload runs): setInputFiles doesn't wait for that.
  const input = page.getByLabel("Upload image");
  await expect(input).toBeEnabled();
  await input.setInputFiles({ name: `${name}.png`, mimeType: "image/png", buffer: await picture(page, side) });
  await expect(page.getByRole("status")).toHaveText("Image uploaded.");
  const card = page.locator("[data-media]").filter({ visible: true }).filter({ hasText: name });
  return (await card.getAttribute("data-media"))!;
}

/** Reloads `path` until `check` passes. */
async function eventually(page: Page, path: string, check: () => Promise<void>) {
  await expect(async () => {
    await page.goto(path);
    await check();
  }).toPass({ timeout: 60_000, intervals: [1_000, 2_000, 5_000] });
}

const cssVar = (page: Page, name: string) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
/** Where the header, hero and footer sit: must not move when the colours change. */
const layout = (page: Page) =>
  page.evaluate(() =>
    ["header", "main h1", "footer"].map((s) => {
      const r = document.querySelector(s)!.getBoundingClientRect();
      return [Math.round(r.x), Math.round(r.y + window.scrollY), Math.round(r.width), Math.round(r.height)];
    }),
  );
/** Layout shift during the page load (CLS-style sum, buffered entries). */
const shift = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let total = 0;
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!e.hadRecentInput) total += e.value;
        }).observe({ type: "layout-shift", buffered: true });
        setTimeout(() => resolve(total), 500);
      }),
  );

test.beforeAll(async () => {
  saved = await queryDb<Row>("SELECT * FROM cms_settings WHERE `key` = 'theme'");
});

test.afterAll(async () => {
  await queryDb("DELETE FROM cms_settings WHERE `key` = 'theme'");
  for (const row of saved) await queryDb("INSERT INTO cms_settings (`key`, value, updated_by, updated_at) VALUES (?, ?, ?, ?)", [row.key, JSON.stringify(row.value), row.updated_by, row.updated_at]);
});

test("switching the preset recolours the site without moving anything; accent, logo and app icon", async ({ page, browser, request }) => {
  test.setTimeout(240_000);
  const visitorContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const visitor = await visitorContext.newPage();
  await visitor.goto("/en");
  const before = await layout(visitor);

  // Pictures for the logo and the icon.
  await loginWithTestOtp(page, await contentEditor(), "/en/admin/website/media");
  const logo = await upload(page, `Theme logo ${RAND}`, 256);
  const icon = await upload(page, `Theme icon ${RAND}`, 600);

  await page.goto("/en/admin/website/theme");
  const save = page.getByRole("button", { name: "Save and publish" });
  await expect(save).toBeEnabled();
  // Start from today's look (an earlier run may have left something).
  await page.getByRole("radio", { name: /GharCare Navy/ }).check();
  await page.getByRole("combobox", { name: "Accent", exact: true }).selectOption("");
  await page.getByRole("combobox", { name: "Logo", exact: true }).selectOption("");
  await page.getByRole("combobox", { name: "App icon and browser tab icon" }).selectOption("");
  await save.click();
  await expect(page.getByRole("status")).toHaveText(/Saved|Nothing changed/);

  // Royal Blue: the preview follows at once, the site after saving.
  await page.getByRole("radio", { name: /Royal Blue/ }).check();
  await expect(page.getByTestId("theme-preview")).toHaveAttribute("data-preset", "royal");
  await save.click();
  await expect(page.getByRole("status")).toHaveText("Saved. The website uses the new look now.");

  await eventually(visitor, "/en", async () => {
    expect(await cssVar(visitor, "--color-navy-700")).toBe("#183280");
  });
  await expect(visitor.locator("footer")).toHaveCSS("background-color", "rgb(15, 33, 86)");
  // The browser bar: the preset in light mode, the fixed dark page colour in dark mode (P8-T15).
  await expect(visitor.locator('meta[name="theme-color"][media="(prefers-color-scheme: light)"]')).toHaveAttribute("content", "#183280");
  await expect(visitor.locator('meta[name="theme-color"][media="(prefers-color-scheme: dark)"]')).toHaveAttribute("content", "#0d1520");
  expect(await layout(visitor)).toEqual(before);
  expect(await shift(visitor)).toBe(0);
  expect((await (await request.get("/manifest.webmanifest")).json()).theme_color).toBe("#183280");
  // A page with a [slug] is rebuilt whole after the tag expires (it answered 500 before ensureStatic).
  const service = await request.get("/en/services/ac-repair");
  expect(service.status()).toBe(200);
  expect(await service.text()).toContain("--color-navy-700:#183280");

  // Holi from now until tomorrow: the orange changes, the navy stays.
  const tomorrow = new Date(Date.now() + 330 * 60_000 + 86_400_000).toISOString().slice(0, 16);
  await page.getByRole("combobox", { name: "Accent", exact: true }).selectOption("holi");
  await page.getByLabel("Ends (India time)").fill(tomorrow);
  // Logo and app icon from the library.
  await page.getByRole("combobox", { name: "Logo", exact: true }).selectOption(logo);
  await page.getByRole("combobox", { name: "App icon and browser tab icon" }).selectOption(icon);
  await expect(page.getByTestId("theme-preview").getByTestId("logo-image")).toBeVisible();
  await save.click();
  await expect(page.getByRole("status")).toHaveText("Saved. The website uses the new look now.");

  await eventually(visitor, "/en", async () => {
    expect(await cssVar(visitor, "--color-orange-500")).toBe("#f78fc6");
  });
  expect(await cssVar(visitor, "--color-navy-700")).toBe("#183280");
  await expect(visitor.getByRole("banner").getByTestId("logo-image")).toHaveAttribute("src", `/api/files/${logo}`);
  expect(await layout(visitor)).toEqual(before);

  const favicon = await visitor.locator('link[rel="icon"]').getAttribute("href");
  expect(favicon).toMatch(/^\/icons\/app\/favicon-48\.png\?v=[0-9a-f-]{36}$/);
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  const maskable = manifest.icons.find((i: { purpose: string }) => i.purpose === "maskable").src as string;
  expect(maskable).toMatch(/^\/icons\/app\/maskable-512\.png\?v=/);
  for (const [path, side] of [[favicon!, 48], [maskable, 512], [(await visitor.locator('link[rel="apple-touch-icon"]').getAttribute("href"))!, 180]] as const) {
    const res = await request.get(path);
    expect(res.headers()["content-type"]).toBe("image/png");
    const bytes = await res.body();
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([side, side]);
  }

  // Back to today's look through the form.
  await page.getByRole("radio", { name: /GharCare Navy/ }).check();
  await page.getByRole("combobox", { name: "Accent", exact: true }).selectOption("");
  await page.getByRole("combobox", { name: "Logo", exact: true }).selectOption("");
  await page.getByRole("combobox", { name: "App icon and browser tab icon" }).selectOption("");
  await save.click();
  await expect(page.getByRole("status")).toHaveText("Saved. The website uses the new look now.");
  await eventually(visitor, "/en", async () => {
    expect(await cssVar(visitor, "--color-navy-700")).toBe("#123b69");
  });
  await expect(visitor.locator("#theme-colours")).toHaveCount(0);
  await expect(visitor.locator('link[rel="icon"]')).toHaveAttribute("href", "/icon.svg");
  await visitorContext.close();
});
