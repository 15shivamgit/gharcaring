import { expect, test, type Page } from "@playwright/test";
import { completeProfile, field, loginWithTestOtp, randomTestNumber } from "./helpers";

/*
 * P2-T05: booking wizard step 1 — quick-pick issues, note, rate card, photos compressed in the
 * browser (≤ 400 KB), and the draft surviving step changes, back/forward and a refresh.
 */

/** A large, noisy photo (worst case for compression), made by the browser as a PNG. */
async function bigPhoto(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 2400;
    canvas.height = 1800;
    const ctx = canvas.getContext("2d")!;
    const image = ctx.createImageData(canvas.width, canvas.height);
    for (let i = 0; i < image.data.length; i += 4) {
      image.data[i] = (i / 4) % 256;
      image.data[i + 1] = Math.random() * 256;
      image.data[i + 2] = 128;
      image.data[i + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    return canvas.toDataURL("image/png").split(",")[1]!;
  });
  return Buffer.from(base64, "base64");
}

test("step 1: issues, note, photo; the draft survives next/back/refresh", async ({ page }, testInfo) => {
  test.slow(); // long flow + image compression: 3× the default timeout
  await loginWithTestOtp(page, randomTestNumber());
  await page.getByRole("button", { name: /I need a service/ }).click();
  await completeProfile(page, "Asha Kumari");
  await expect(page).toHaveURL(/\/en\/app$/);

  // Mobile project: behave like a low-end phone (4× slower CPU) for the wizard itself.
  if (testInfo.project.name === "mobile") {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  }

  // Home tile → wizard step 1.
  await page.getByTestId("service-grid").getByRole("link", { name: /AC Repair/ }).click();
  await expect(page).toHaveURL(/\/en\/app\/book\/ac-repair$/);
  await expect(page.getByRole("heading", { level: 1, name: "Book AC Repair" })).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "Step 1/3" })).toBeVisible();
  await expect(page.getByText("Inspection fee: ₹199")).toBeVisible();

  // Nothing picked yet.
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Pick a problem or write a short note.")).toBeVisible();

  const chip = (name: string) => page.getByRole("button", { name, exact: true });
  await chip("Not cooling").click();
  await chip("Water leaking").click();
  await expect(chip("Not cooling")).toHaveAttribute("aria-pressed", "true");
  await field(page, "Describe the problem (optional)").fill("Started after the power cut");
  await expect(page.getByText("27/500")).toBeVisible();

  // Collapsible rate card: closed in the form on phones; open in the sidebar from lg (one copy each).
  const gasRefill = page.getByText("Gas refill (full)").filter({ visible: true });
  if (testInfo.project.name === "mobile") {
    await expect(gasRefill).toHaveCount(0);
    await page.getByText("Usual repair prices").filter({ visible: true }).click();
  }
  await expect(gasRefill).toBeVisible();

  // Photo: a ~2400×1800 noisy PNG is shrunk to WebP ≤ 400 KB in the browser.
  const photo = await bigPhoto(page);
  expect(photo.length).toBeGreaterThan(2_000_000);
  await page.locator('input[type="file"]').setInputFiles({ name: "ac.png", mimeType: "image/png", buffer: photo });
  const preview = page.getByTestId("problem-photo");
  await expect(preview).toHaveCount(1, { timeout: 20_000 });
  expect(Number(await preview.getAttribute("data-bytes"))).toBeLessThanOrEqual(400_000);
  expect(await preview.getAttribute("data-type")).toMatch(/^image\/(webp|jpeg)$/);

  // Next step shows what was picked.
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/en\/app\/book\/ac-repair\/address$/);
  await expect(page.getByRole("progressbar", { name: "Step 2/3" })).toBeVisible();
  const summary = page.getByTestId("draft-summary");
  await expect(summary).toContainText("Not cooling · Water leaking · Started after the power cut");
  await expect(summary).toContainText("Photos: 1");

  // Back: everything is still there.
  await page.goBack();
  await expect(page).toHaveURL(/\/en\/app\/book\/ac-repair$/);
  await expect(chip("Not cooling")).toHaveAttribute("aria-pressed", "true");
  await expect(chip("Water leaking")).toHaveAttribute("aria-pressed", "true");
  await expect(field(page, "Describe the problem (optional)")).toHaveValue("Started after the power cut");
  await expect(page.getByTestId("problem-photo")).toHaveCount(1);

  // Refresh: still there.
  await page.reload();
  await expect(chip("Not cooling")).toHaveAttribute("aria-pressed", "true");
  await expect(field(page, "Describe the problem (optional)")).toHaveValue("Started after the power cut");
  await expect(page.getByTestId("problem-photo")).toHaveCount(1);

  // Forward again, then remove the photo and unpick a chip.
  await page.goForward();
  await expect(page.getByTestId("draft-summary")).toContainText("Photos: 1");
  await page.goBack();
  await page.getByRole("button", { name: "Remove photo 1" }).click();
  await expect(page.getByTestId("problem-photo")).toHaveCount(0);
  await chip("Water leaking").click();
  await page.reload();
  await expect(page.getByTestId("problem-photo")).toHaveCount(0);
  await expect(chip("Water leaking")).toHaveAttribute("aria-pressed", "false");
});

test("step 1 in Hindi; unknown service is not found", async ({ page }) => {
  await loginWithTestOtp(page, randomTestNumber());
  await page.getByRole("button", { name: /I need a service/ }).click();
  await completeProfile(page);
  await expect(page).toHaveURL(/\/en\/app$/);
  await page.goto("/hi/app/book/geyser-repair");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("गीज़र रिपेयर बुक करें");
  await expect(page.getByRole("button", { name: "गर्म नहीं हो रहा", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "आगे बढ़ें" })).toBeVisible();
  await page.goto("/en/app/book/tv-repair");
  await expect(page.getByText("Page not found")).toBeVisible();
});
