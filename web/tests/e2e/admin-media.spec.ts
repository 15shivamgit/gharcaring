import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { loginWithTestOtp, queryDb, unusedTestNumber } from "./helpers";

/*
 * AC-T09 (09 §7.1, §7.3): the media library (upload → served with long cache headers → alt texts
 * → "Used in" blocks delete → delete) and the preview gate: only staff with `cms.edit` get the
 * Draft Mode cookie; signed-out visitors and other staff are refused.
 *
 * Staff screens on a desktop, so it runs once.
 */

test.skip(({ isMobile }) => isMobile, "staff screens; run once on desktop");

const RAND = Math.random().toString(36).slice(2, 8);
const PAGE_KEY = `service:e2e-${RAND}`;

/** A staff member with `role`; returns their number and id. */
async function staff(role: "content_editor" | "ops_agent", name: string): Promise<{ phone: string; id: string }> {
  const phone = await unusedTestNumber();
  const id = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, name, `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', ?, '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`, name]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, ?, ?)", [id, role, JSON.stringify(["Begusarai"])]);
  return { phone, id };
}

/** A 2000×1000 PNG drawn in the browser (the library shrinks it to 1600 px wide). */
async function photo(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 2000;
    canvas.height = 1000;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#1f3a5f";
    ctx.fillRect(0, 0, 2000, 1000);
    ctx.fillStyle = "#f28c28";
    ctx.fillRect(400, 200, 1200, 600);
    return canvas.toDataURL("image/png").split(",")[1]!;
  });
  return Buffer.from(base64, "base64");
}

test.describe.configure({ mode: "serial" });

test("a content editor uploads a site image, describes it, sees where it is used and deletes it", async ({ page }) => {
  test.setTimeout(120_000);
  const editor = await staff("content_editor", "Site Editor");
  await loginWithTestOtp(page, editor.phone);
  await expect(page).toHaveURL(/\/en\/admin$/);
  await page.getByRole("complementary").getByRole("link", { name: "Website" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/website\/home$/);
  await page.getByRole("navigation", { name: "Website" }).filter({ visible: true }).getByRole("link", { name: "Media library" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/website\/media$/);
  await expect(page.getByRole("heading", { name: "Media library" })).toBeVisible();

  // Upload: prepared in the browser, then listed with its new size.
  await page.getByLabel("Upload image").setInputFiles({ name: `E2E hero ${RAND}.png`, mimeType: "image/png", buffer: await photo(page) });
  await expect(page.getByRole("status")).toHaveText("Image uploaded.");
  const card = page.locator("[data-media]").filter({ hasText: `E2E hero ${RAND}` });
  await expect(card).toContainText("1600×800");
  await expect(card).toContainText("No alt text yet");
  await expect(card).toContainText("Not used yet");
  const id = (await card.getAttribute("data-media"))!;

  // Served to anyone, cached for a year.
  const served = await page.request.get(`/api/files/${id}`);
  expect(served.status()).toBe(200);
  expect(served.headers()["content-type"]).toMatch(/^image\/(webp|jpeg)$/);
  expect(served.headers()["cache-control"]).toBe("public, max-age=31536000, immutable");
  expect((await served.body()).byteLength).toBeLessThanOrEqual(300_000);

  // Alt texts in both languages.
  await card.getByRole("button", { name: `Edit details: E2E hero ${RAND}` }).click();
  const details = page.getByRole("dialog", { name: "Image details" });
  await details.getByLabel("Alt text (English)").fill(`Technician at work ${RAND}`);
  await details.getByLabel("Alt text (Hindi)").fill("काम करता टेक्नीशियन");
  await details.getByRole("button", { name: "Save" }).click();
  await expect(details.getByRole("status")).toHaveText("Saved.");
  await details.getByRole("button", { name: "Close" }).click();
  await expect(card.getByRole("img", { name: `Technician at work ${RAND}` })).toBeVisible();
  await expect(card).not.toContainText("No alt text yet");

  // Search by alt text.
  const search = page.getByRole("search").filter({ visible: true }); // not the header's command palette
  await search.getByRole("searchbox", { name: "Search by name or alt text" }).fill(`at work ${RAND}`);
  await search.getByRole("button", { name: "Search" }).click();
  await expect(page).toHaveURL(new RegExp(`q=at\\+work\\+${RAND}`));
  await expect(page.locator("[data-media]").filter({ visible: true })).toHaveCount(1);

  // Used in a block draft: delete is blocked.
  const blockId = randomUUID();
  await queryDb("INSERT INTO cms_blocks (id, page, type, draft, status, updated_by) VALUES (?, ?, 'hero', ?, 'draft', ?)", [
    blockId,
    PAGE_KEY,
    JSON.stringify({ sort: 0, visible: true, data: { imageId: id } }),
    editor.id,
  ]);
  await page.reload();
  const usedCard = page.locator(`[data-media="${id}"]`).filter({ visible: true });
  await expect(usedCard.getByTestId("media-uses")).toHaveText(`Block: ${PAGE_KEY} · hero (draft only)`);
  await expect(usedCard.getByRole("button", { name: `Delete: E2E hero ${RAND}` })).toBeDisabled();
  await expect(usedCard).toContainText("Used on the website, so it can't be deleted.");

  // Not used any more: it can go, and the file is gone too.
  await queryDb("DELETE FROM cms_blocks WHERE id = ?", [blockId]);
  await page.reload();
  await usedCard.getByRole("button", { name: `Delete: E2E hero ${RAND}` }).click();
  const confirm = page.getByRole("dialog", { name: "Delete this image?" });
  await confirm.getByRole("button", { name: "Delete image" }).click();
  await expect(page.locator(`[data-media="${id}"]`)).toHaveCount(0);
  expect((await page.request.get(`/api/files/${id}`)).status()).toBe(404);
  expect(await queryDb("SELECT action FROM admin_audit_log WHERE admin_id = ? AND action LIKE 'media.%' ORDER BY id", [editor.id])).toEqual([
    { action: "media.upload" },
    { action: "media.update" },
    { action: "media.delete" },
  ]);
});

test("preview: only staff with cms.edit get Draft Mode; everyone else is refused without the cookie", async ({ page, playwright, baseURL }) => {
  test.setTimeout(90_000);
  const draftCookie = (headers: { name: string; value: string }[]) => headers.find((h) => h.name.toLowerCase() === "set-cookie" && h.value.includes("__prerender_bypass"));

  // Signed out.
  const anonymous = await playwright.request.newContext({ baseURL });
  const signedOut = await anonymous.get("/api/cms/preview?path=/en", { maxRedirects: 0 });
  expect(signedOut.status()).toBe(401);
  expect(draftCookie(signedOut.headersArray())).toBeUndefined();
  expect((await anonymous.get("/api/cms/preview?path=https://evil.test", { maxRedirects: 0 })).status()).toBe(400);
  await anonymous.dispose();

  // Staff without cms.edit.
  const agent = await staff("ops_agent", "Ops Agent");
  await loginWithTestOtp(page, agent.phone);
  const refused = await page.request.get("/api/cms/preview?path=/en", { maxRedirects: 0 });
  expect(refused.status()).toBe(403);
  expect(draftCookie(refused.headersArray())).toBeUndefined();
  await page.context().clearCookies();

  // A content editor: the cookie, then back to the page; leaving clears it.
  const editor = await staff("content_editor", "Preview Editor");
  await loginWithTestOtp(page, editor.phone);
  const allowed = await page.request.get("/api/cms/preview?path=/en/services", { maxRedirects: 0 });
  expect(allowed.status()).toBe(307);
  expect(allowed.headers()["location"]).toBe("/en/services");
  expect(draftCookie(allowed.headersArray())).toBeDefined();
  expect((await page.context().cookies()).some((c) => c.name === "__prerender_bypass")).toBe(true);
  expect((await page.request.get("/api/cms/preview?path=//evil.test", { maxRedirects: 0 })).status()).toBe(400);

  const left = await page.request.post("/api/cms/preview/exit", { form: { path: "/en/services" }, maxRedirects: 0 });
  expect(left.status()).toBe(303);
  expect(left.headers()["location"]).toBe("/en/services");
  expect((await page.context().cookies()).some((c) => c.name === "__prerender_bypass")).toBe(false);
});
